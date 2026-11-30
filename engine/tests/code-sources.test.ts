/** GitHub repos, code files and Jupyter notebooks as sources (#93), read from fixtures with no network. */
import { describe, expect, it } from "vitest";
import { AssetStore } from "../src/assets";
import { ZipWriter } from "../src/backup/zip";
import { createSourceExtractor } from "../src/extract";
import { readerKind, linkReader } from "../src/extract/readers";
import { gitignoreRule, githubTargetOf } from "../src/extract/readers/github";
import { notebookMarkdown } from "../src/extract/readers/notebook";
import { fileKind } from "../src/sources/service";
import { contentTypeForName, folderContentType } from "../src/uploads";
import type { R2BucketLike } from "../src/types";
import { bytesAnswer, jsonAnswer, routedFetch, textAnswer, toArrayBuffer } from "./fixtures/routes";

const upload = (text: string, contentType: string, filename: string) => ({ bytes: toArrayBuffer(new TextEncoder().encode(text)), contentType, filename });

function memoryBucket(): R2BucketLike {
  const store = new Map<string, ArrayBuffer>();
  return {
    async put(key: string, value: ArrayBuffer) {
      store.set(key, value);
      return {} as never;
    },
    async get(key: string) {
      const value = store.get(key);
      return value ? ({ arrayBuffer: async () => value } as never) : null;
    },
    async head() {
      return null;
    },
  } as unknown as R2BucketLike;
}

async function zipOf(files: Record<string, string | Uint8Array>): Promise<Uint8Array> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const zip = new ZipWriter(writable.getWriter());
  const done = (async () => {
    for (const [name, data] of Object.entries(files)) await zip.add(name, data);
    await zip.finish();
  })();
  const bytes = new Uint8Array(await new Response(readable).arrayBuffer());
  await done;
  return bytes;
}

const notebook = {
  nbformat: 4,
  metadata: { kernelspec: { language: "python", name: "python3" } },
  cells: [
    { cell_type: "markdown", source: ["# Fitting a line\n", "We fit **y = ax + b**."] },
    { cell_type: "code", source: ["a, b = 2, 1\n", "print(a * 3 + b)"], outputs: [{ output_type: "stream", name: "stdout", text: ["7\n"] }] },
    { cell_type: "code", source: "a / 0", outputs: [{ output_type: "error", ename: "ZeroDivisionError", evalue: "division by zero", traceback: ["\u001b[0;31mZeroDivisionError\u001b[0m: division by zero"] }] },
    { cell_type: "code", source: "plot()", outputs: [{ output_type: "display_data", data: { "text/plain": "<Figure>", "image/png": btoa("\x89PNG fake picture") } }] },
  ],
};

describe("a code file", () => {
  it("is read with its name and language as one code block", async () => {
    const source = await createSourceExtractor().extract({ sourceText: "", sourceKind: "text", uploadBytes: upload("def area(r):\n    return 3.14 * r * r\n", "text/x-python", "geometry.py") });
    expect(source.title).toBe("geometry.py");
    expect(source.text).toBe("# geometry.py\n\n```python\ndef area(r):\n    return 3.14 * r * r\n```");
    expect(source.metadata).toMatchObject({ extraction: "code", language: "python", lines: "3" });
    expect(source.accessLevel).toBe("full");
  });

  it("is read as code even when a browser sends a TypeScript file as a video", async () => {
    const source = await createSourceExtractor().extract({ sourceText: "", sourceKind: "text", uploadBytes: upload("export const x: number = 1;", "video/mp2t", "x.ts") });
    expect(source.metadata.language).toBe("typescript");
    expect(fileKind("video/mp2t", "x.ts")).toBe("text");
  });

  it("is taken by its ending, but not from a linked folder", () => {
    expect(contentTypeForName("main.go")).toBe("text/plain");
    expect(contentTypeForName("Notebook.ipynb")).toBe("application/x-ipynb+json");
    expect(folderContentType("main.go")).toBeUndefined();
    expect(folderContentType("analysis.ipynb")).toBe("application/x-ipynb+json");
  });

  it("is read from a raw link by what it serves", async () => {
    const url = "https://example.org/files/sort.rs";
    const fetchImpl = routedFetch({ [url]: textAnswer("fn main() {}\n", "text/plain; charset=utf-8") });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: url, sourceKind: "web", fetchImpl });
    expect(source.text).toContain("```rust\nfn main() {}");
    expect(source.originalURL).toBe(url);
  });

  it("keeps a code fence inside the code from closing the block", async () => {
    const source = await createSourceExtractor().extract({ sourceText: "", sourceKind: "text", uploadBytes: upload('doc = """\n```\nnot the end\n```\n"""', "text/plain", "doc.py") });
    expect(source.text).toContain("````python\n");
  });
});

describe("a Jupyter notebook", () => {
  it("is read as its cells: Markdown as it is, code as code, and each cell's output after it", () => {
    const reading = notebookMarkdown(JSON.stringify(notebook), "fit.ipynb")!;
    expect(reading.title).toBe("Fitting a line");
    expect(reading.markdown).toContain("We fit **y = ax + b**.");
    expect(reading.markdown).toContain("```python\na, b = 2, 1\nprint(a * 3 + b)\n```\n\n```output\n7\n```");
    expect(reading.markdown).toContain("```output\nZeroDivisionError: division by zero\n```");
    expect(reading.markdown).toContain("```output\n<Figure>\n```");
    expect(reading.pictures).toHaveLength(1);
    expect(notebookMarkdown("{not json", "x.ipynb")).toBeUndefined();
  });

  it("becomes a source with its pictures kept", async () => {
    const bucket = memoryBucket();
    const source = await createSourceExtractor().extract({
      sourceText: "",
      sourceKind: "text",
      uploadBytes: upload(JSON.stringify(notebook), "application/x-ipynb+json", "fit.ipynb"),
      assetStore: new AssetStore(bucket),
    });
    expect(source.title).toBe("Fitting a line");
    expect(source.text.startsWith("# Fitting a line\nWe fit")).toBe(true);
    expect(source.metadata).toMatchObject({ extraction: "notebook", cells: "4", codeCells: "3", language: "python" });
    expect(source.assets?.[0]).toMatchObject({ kind: "figure", caption: "Output of cell 4", contentType: "image/png" });
    expect(fileKind("application/x-ipynb+json", "fit.ipynb")).toBe("text");
  });
});

describe("a GitHub link", () => {
  it("names a repo, a folder of it or one file; other pages are pages", () => {
    expect(githubTargetOf(new URL("https://github.com/ada/engine"))).toEqual({ owner: "ada", repo: "engine", file: false });
    expect(githubTargetOf(new URL("https://github.com/ada/engine.git"))?.repo).toBe("engine");
    expect(githubTargetOf(new URL("https://github.com/ada/engine/tree/main/src"))).toEqual({ owner: "ada", repo: "engine", ref: "main", path: "src", file: false });
    expect(githubTargetOf(new URL("https://github.com/ada/engine/blob/v2/src/a.py"))).toEqual({ owner: "ada", repo: "engine", ref: "v2", path: "src/a.py", file: true });
    for (const page of ["https://github.com/ada", "https://github.com/ada/engine/issues/4", "https://github.com/orgs/ada/people", "https://github.com/settings/profile", "https://gist.github.com/ada/1"]) {
      expect(linkReader(page)?.id, page).not.toBe("github");
    }
    expect(readerKind("https://github.com/ada/engine")).toBe("text");
  });

  it("reads gitignore rules the simple way", () => {
    expect(gitignoreRule("*.log")("logs/run.log")).toBe(true);
    expect(gitignoreRule("secret.txt")("config/secret.txt")).toBe(true);
    expect(gitignoreRule("/top.txt")("deep/top.txt")).toBe(false);
    expect(gitignoreRule("tmp/")("a/tmp/x")).toBe(true);
    expect(gitignoreRule("tmp/")("a/tmpfile")).toBe(false);
  });

  it("downloads a repo as its zip and reads its README, file tree and text files, dropping ignored and binary ones", async () => {
    const zip = await zipOf({
      "engine-abc123/README.md": "# Engine\n\nA tiny engine that turns sources into videos.",
      "engine-abc123/.gitignore": "*.log\nsecret.txt\n",
      "engine-abc123/src/index.ts": "export function start(): void {\n  console.log('go');\n}\n",
      "engine-abc123/src/fit.ipynb": JSON.stringify(notebook),
      "engine-abc123/src/logo.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]),
      "engine-abc123/run.log": "noise",
      "engine-abc123/secret.txt": "do not read",
      "engine-abc123/node_modules/left-pad/index.js": "module.exports = pad;",
      "engine-abc123/package-lock.json": "{}",
      "engine-abc123/LICENSE": "MIT License",
    });
    const fetchImpl = routedFetch({
      "https://api.github.com/repos/ada/engine": jsonAnswer({ description: "Sources in, videos out." }),
      "https://github.com/ada/engine/archive/HEAD.zip": bytesAnswer(zip, "application/zip"),
    });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: "https://github.com/ada/engine", sourceKind: "web", fetchImpl });
    expect(source.kind).toBe("text");
    expect(source.title).toBe("ada/engine");
    expect(source.excerpt).toBe("Sources in, videos out.");
    expect(source.text.startsWith("# ada/engine\n\nSources in, videos out.\n\n## Files\n\n```text\n")).toBe(true);
    const tree = /## Files\n\n```text\n([\s\S]*?)\n```/.exec(source.text)![1].split("\n");
    expect([...tree].sort()).toEqual([".gitignore", "LICENSE", "README.md", "package-lock.json", "src/fit.ipynb", "src/index.ts", "src/logo.png"].sort());
    // README first, then the rest; code as code, a notebook as its cells.
    expect(source.text.indexOf("## README.md")).toBeLessThan(source.text.indexOf("## src/index.ts"));
    expect(source.text).toContain("## src/index.ts\n\n```typescript\nexport function start(): void {");
    expect(source.text).toContain("## src/fit.ipynb\n\n# Fitting a line\nWe fit **y = ax + b**.");
    expect(source.text).toContain("## LICENSE\n\n```text\nMIT License\n```");
    expect(source.text).not.toContain("do not read");
    expect(source.text).not.toContain("left-pad");
    expect(source.text).not.toContain("## package-lock.json");
    expect(source.text).not.toContain("## src/logo.png");
    expect(source.metadata).toMatchObject({ extraction: "github-repo", owner: "ada", repo: "engine", ref: "HEAD", files: "7", filesRead: "5" });
    expect(source.accessLevel).toBe("full");
  });

  it("reads one folder of a repo from a tree link", async () => {
    const zip = await zipOf({ "engine-main/README.md": "# Engine", "engine-main/src/a.py": "print('a')\n", "engine-main/docs/b.md": "# B" });
    const fetchImpl = routedFetch({ "https://github.com/ada/engine/archive/main.zip": bytesAnswer(zip, "application/zip") });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: "https://github.com/ada/engine/tree/main/src", sourceKind: "web", fetchImpl });
    expect(source.title).toBe("ada/engine/src");
    expect(source.text).toContain("## a.py\n\n```python\nprint('a')");
    expect(source.text).not.toContain("# B");
  });

  it("says only part was read when a repo is larger than one source holds", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 30; i++) files[`big-1/src/part${String(i).padStart(2, "0")}.py`] = `x = ${i}\n`.repeat(200);
    const fetchImpl = routedFetch({ "https://github.com/ada/big/archive/HEAD.zip": bytesAnswer(await zipOf(files), "application/zip") });
    const source = await createSourceExtractor({ maxTextChars: 20_000, readTextChars: 20_000 }).extract({ sourceText: "", sourceURL: "https://github.com/ada/big", sourceKind: "web", fetchImpl });
    expect(source.accessLevel).toBe("partial");
    expect(source.limitations[0]).toMatch(/^Only \d+ of the 30 text files in this repository were read/);
  });

  it("reads a file link as that one file, from its raw copy", async () => {
    const fetchImpl = routedFetch({ "https://raw.githubusercontent.com/ada/engine/main/src/a.py": textAnswer("print('a')\n", "text/plain") });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: "https://github.com/ada/engine/blob/main/src/a.py", sourceKind: "web", fetchImpl });
    expect(source.text).toBe("# a.py\n\n```python\nprint('a')\n```");
    expect(source.originalURL).toBe("https://github.com/ada/engine/blob/main/src/a.py");
  });

  it("is read as a page when the repo cannot be downloaded", async () => {
    const fetchImpl = routedFetch({});
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: "https://github.com/ada/private", sourceKind: "web", fetchImpl });
    expect(source.metadata.extraction).not.toBe("github-repo");
  });
});
