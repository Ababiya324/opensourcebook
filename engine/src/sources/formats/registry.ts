import { chatgpt, claude, telegram, whatsapp } from "./chats";
import { clippings, keep, markdown, readwise } from "./notes";
import { file, type ExportFile, type ExportInput } from "./types";
import { EXPORT_ZIP_LIMITS, ExportError, readExportZip } from "./zip";
export { ExportError } from "./zip";
export const EXPORT_FORMATS = [chatgpt, claude, telegram, keep, clippings, whatsapp, readwise, markdown] as const;
/** A ZIP is taken as an archive (`index.ts`); `expandExport` reads one first, as a notes or chat export when it is one. */
export const EXPORT_UPLOAD_TYPES = [
  { contentType: "application/json", extensions: ["json"], group: "exports" },
];
const stripIds = (name: string) => name.split("/").map(p => p.replace(/[ _-]?[a-f0-9]{32}(?=\.|$)/gi, "")).join("/");
function parse(name: string, bytes: Uint8Array): ExportFile[] | undefined {
  const text = new TextDecoder().decode(bytes);
  let json: unknown;
  if (/\.json$/i.test(name)) { try { json = JSON.parse(text); } catch { throw new ExportError("This JSON export is damaged. Export it again and try again."); } }
  const input: ExportInput = { name, text, json };
  for (const format of EXPORT_FORMATS) { const files = format.read(input); if (files) return files; }
  return undefined;
}
/**
 * A whole import is validated and shaped before the caller writes any file or source. Undefined when the file is not
 * an export, a ZIP included: a ZIP with no notes or chats in it is an ordinary archive. Files in an export ZIP that no
 * note or chat format reads are kept beside the notes, not read (`source: false`).
 */
export function expandExport(name: string, bytes: Uint8Array): ExportFile[] | undefined {
  let files: ExportFile[];
  if (/\.zip$/i.test(name)) {
    let entries;
    try { entries = readExportZip(bytes); } catch (e) { throw new ExportError(e instanceof Error ? e.message : "This ZIP could not be read."); }
    const paths = new Map(entries.map(e => [e.name, stripIds(e.name)]));
    if (new Set(paths.values()).size !== paths.size) throw new ExportError("Two export files have the same name after cleaning. Rename them before importing.");
    files = [];
    for (const entry of entries) {
      if (entry.name.split("/").some(p => p.startsWith(".") || p === "__MACOSX")) continue;
      const clean = paths.get(entry.name)!;
      if (/\.(md|markdown|csv)$/i.test(clean)) {
        let text = new TextDecoder().decode(entry.bytes);
        text = text.replace(/\]\(([^)]+)\)/g, (whole, target: string) => {
          if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(target)) return whole;
          try { return `](${encodeURI(stripIds(decodeURIComponent(target)))})`; } catch { return whole; }
        });
        const parsed = parse(clean, new TextEncoder().encode(text)) ?? [file(clean, text, "text/csv")];
        files.push(...parsed!);
      } else if (/\.(json|txt)$/i.test(clean)) {
        const parsed = parse(clean, entry.bytes);
        if (parsed) files.push(...parsed.map(f => ({ ...f, name: clean.includes("/") ? clean.slice(0, clean.lastIndexOf("/") + 1) + f.name : f.name })));
        else files.push({ name: clean, bytes: entry.bytes, contentType: "application/octet-stream", source: false });
      } else files.push({ name: clean, bytes: entry.bytes, contentType: "application/octet-stream", source: false });
    }
    if (!files.some(f => f.source)) return undefined;
  } else {
    const parsed = parse(name, bytes);
    if (!parsed) return undefined;
    files = parsed;
  }
  const used = new Set<string>();
  for (const f of files) {
    let candidate = f.name, n = 2;
    while (used.has(candidate)) candidate = f.name.replace(/(\.[^./]+)?$/, (_, ext = "") => ` (${n++})${ext}`);
    used.add(candidate); f.name = candidate;
  }
  if (files.length > EXPORT_ZIP_LIMITS.entries || files.some(f => f.bytes.length > EXPORT_ZIP_LIMITS.entryBytes) || files.reduce((n, f) => n + f.bytes.length, 0) > EXPORT_ZIP_LIMITS.totalBytes) throw new ExportError("This export has too many notes or is too large.");
  return files;
}
