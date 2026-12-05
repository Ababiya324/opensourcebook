/**
 * A Jupyter notebook (#93), uploaded or linked: its Markdown cells as they are, its code cells as code blocks in the
 * notebook's language, and each code cell's text output (printed text, results, errors) after it. Pictures a cell
 * drew (PNG and JPEG outputs) are kept as the source's pictures when a picture store is bound.
 */
import type { AssetRef, SourceEnvelope } from "../../types";
import { boundedFetch } from "../../net";
import { ReadingGaps } from "../limits";
import { MAX_UPLOAD_BYTES } from "../../limits";
import { depthFor, extensionOf, fileNameOf, readerEnvelope, readTextCapped, type ReadInput, type Reader } from "./reader";

const MAX_NOTEBOOK_BYTES = MAX_UPLOAD_BYTES;
/** Longest text output kept from one cell; a long log keeps its start and end. */
const MAX_OUTPUT_CHARS = 4_000;
const MAX_PICTURES = 20;
const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

export const notebookReader: Reader = {
  id: "notebook",
  kindOf: (url) => (extensionOf(url.pathname) === "ipynb" ? "text" : undefined),
  served: (contentType, url) => extensionOf(url.pathname) === "ipynb" && !contentType.includes("text/html"),
  fileKind: "text",
  file: (contentType, filename) => extensionOf(filename) === "ipynb" || contentType.includes("x-ipynb"),
  async readFile(input) {
    return readNotebook(input, new TextDecoder("utf-8").decode(input.file.bytes), input.file.filename ?? "notebook.ipynb");
  },
  async readLink(input) {
    const raw = await readTextCapped(await boundedFetch(input.url, input.fetch, {}, input.ctx.options.timeoutMs), MAX_NOTEBOOK_BYTES);
    if (raw === undefined) return undefined;
    return readNotebook({ ...input }, raw, fileNameOf(new URL(input.url)) ?? "notebook.ipynb", input.url);
  },
};

interface Cell {
  type: string;
  source: string;
  outputs: unknown[];
}

export interface NotebookReading {
  /** The notebook as Markdown, under its title. */
  markdown: string;
  /** The cells alone, for a notebook read as part of something larger. */
  cellsMarkdown: string;
  title?: string;
  language: string;
  cells: number;
  codeCells: number;
  pictures: Array<{ bytes: Uint8Array; contentType: string; cell: number }>;
}

/** A notebook's JSON as Markdown; undefined when it is not a notebook. Version 4, and the older 3, are read. */
export function notebookMarkdown(raw: string, name: string): NotebookReading | undefined {
  let notebook: unknown;
  try {
    notebook = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isObject(notebook)) return undefined;
  const metadata = isObject(notebook.metadata) ? notebook.metadata : {};
  const kernel = isObject(metadata.kernelspec) ? metadata.kernelspec : {};
  const info = isObject(metadata.language_info) ? metadata.language_info : {};
  const language = (str(kernel.language) ?? str(info.name) ?? str(metadata.language) ?? "python").toLowerCase();
  const rawCells = Array.isArray(notebook.cells)
    ? notebook.cells
    : Array.isArray(notebook.worksheets) && isObject(notebook.worksheets[0]) && Array.isArray(notebook.worksheets[0].cells)
      ? notebook.worksheets[0].cells
      : undefined;
  if (!rawCells) return undefined;
  const cells: Cell[] = rawCells.filter(isObject).map((cell) => ({
    type: str(cell.cell_type) ?? "code",
    source: joined(cell.source ?? cell.input),
    outputs: Array.isArray(cell.outputs) ? cell.outputs : [],
  }));

  const blocks: string[] = [];
  const pictures: NotebookReading["pictures"] = [];
  let codeCells = 0;
  let title: string | undefined;
  for (const [index, cell] of cells.entries()) {
    const number = index + 1;
    if (cell.type === "markdown") {
      if (!cell.source.trim()) continue;
      title ??= /^ {0,3}#{1,6}[ \t]+(.+?)[ \t#]*$/m.exec(cell.source)?.[1]?.replace(/[*_`]/g, "").trim();
      blocks.push(cell.source.trim());
      continue;
    }
    if (cell.type === "raw") {
      if (cell.source.trim()) blocks.push(fenced("text", cell.source));
      continue;
    }
    if (cell.type !== "code" && cell.type !== "heading") continue;
    if (cell.type === "heading") {
      blocks.push(`## ${cell.source.trim()}`);
      continue;
    }
    codeCells += 1;
    if (cell.source.trim()) blocks.push(fenced(language, cell.source));
    for (const output of cell.outputs) {
      if (!isObject(output)) continue;
      const kind = str(output.output_type) ?? "";
      if (kind === "stream" || kind === "pyout" || kind === "execute_result" || kind === "display_data") {
        const data = isObject(output.data) ? output.data : output;
        const words = joined(output.text ?? data["text/plain"] ?? data["text/markdown"] ?? data.text);
        if (words.trim()) blocks.push(fenced("output", shortened(stripAnsi(words))));
        for (const [type, key] of [["image/png", "png"], ["image/jpeg", "jpeg"]] as const) {
          const encoded = data[type] ?? data[key];
          if (typeof encoded === "string" || Array.isArray(encoded)) {
            const bytes = fromBase64(joined(encoded).replace(/\s+/g, ""));
            if (bytes && bytes.byteLength <= MAX_PICTURE_BYTES) pictures.push({ bytes, contentType: type, cell: number });
          }
        }
      } else if (kind === "error" || kind === "pyerr") {
        const trace = Array.isArray(output.traceback) ? output.traceback.map(String).join("\n") : `${str(output.ename) ?? "Error"}: ${str(output.evalue) ?? ""}`;
        blocks.push(fenced("output", shortened(stripAnsi(trace))));
      }
    }
  }
  const body = blocks.join("\n\n");
  // A notebook that opens with its own title is not given a second one.
  const titled = /^# /.test(blocks[0] ?? "");
  return {
    markdown: titled ? body : [`# ${title ?? name.replace(/\.ipynb$/i, "")}`, body].filter(Boolean).join("\n\n"),
    cellsMarkdown: body,
    ...(title ? { title } : {}),
    language,
    cells: cells.length,
    codeCells,
    pictures,
  };
}

async function readNotebook(input: ReadInput, raw: string, name: string, url?: string): Promise<SourceEnvelope | undefined> {
  const reading = notebookMarkdown(raw, name);
  if (!reading) return undefined;
  const found = new ReadingGaps();
  const assets: AssetRef[] = [];
  if (input.assetStore) {
    for (const picture of reading.pictures.slice(0, MAX_PICTURES)) {
      const asset = await input.assetStore
        .putAsset(picture.bytes, { kind: "figure", contentType: picture.contentType, caption: `Output of cell ${picture.cell}`, ...(url ? { sourceURL: url } : {}) })
        .catch(() => undefined);
      if (asset) assets.push(asset);
    }
    if (reading.pictures.length > MAX_PICTURES) found.add("Some pictures in this file were left out.", `Notebook drew ${reading.pictures.length} pictures; ${MAX_PICTURES} kept`);
  } else if (reading.pictures.length) {
    found.note("Notebook pictures were not kept because no picture store is bound");
  }
  const max = input.ctx.options.maxTextChars;
  const cut = reading.markdown.length > max;
  if (cut) found.add("Only the start of this notebook was read; it is too long to read whole.", `Notebook cut at ${max} of ${reading.markdown.length} characters`);
  const text = cut ? reading.markdown.slice(0, max) : reading.markdown;
  return readerEnvelope(
    { ...input, ...(url ? { url } : {}) },
    {
      text,
      title: reading.title ?? name,
      excerpt: text.slice(0, 500),
      ...(url ? { canonicalURL: url } : {}),
      ...(assets.length ? { assets } : {}),
      metadata: { extraction: "notebook", language: reading.language, cells: String(reading.cells), codeCells: String(reading.codeCells), fileName: name },
      accessLevel: cut ? "partial" : "full",
      depthCap: depthFor(text.length),
      ...found.fields(),
    },
    "text",
  );
}

function fenced(language: string, body: string): string {
  const longest = Math.max(2, ...[...body.matchAll(/`{3,}/g)].map((match) => match[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${body.replace(/\s+$/, "")}\n${fence}`;
}

function shortened(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  const half = Math.floor(MAX_OUTPUT_CHARS / 2);
  return `${text.slice(0, half)}\n… (${text.length - MAX_OUTPUT_CHARS} characters left out) …\n${text.slice(-half)}`;
}

function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
}

function joined(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((part) => (typeof part === "string" ? part : "")).join("");
  return "";
}

function fromBase64(value: string): Uint8Array | undefined {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
