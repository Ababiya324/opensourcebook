import type { ModuleExtraction } from "../../extract/module";
import { MAX_UPLOAD_BYTES } from "../../limits";
import { readSubtitles } from "./subtitles";
import { readEmail, splitMbox } from "./email";
import { readLatex } from "./latex";
import { readRtf } from "./rtf";
import { readOpenDocument } from "./opendocument";
import { readZip, safeArchivePath, type ArchiveFile } from "./zip";

export interface SourceFile { bytes: ArrayBuffer; contentType: string; filename?: string }
interface Format {
  extensions: string[];
  contentType: string;
  group: string;
  inFolder?: false;
  read?: (file: SourceFile) => string | Promise<string> | { text: string; limitations: string[] };
  expand?: (file: SourceFile) => ArchiveFile[] | Promise<ArchiveFile[]>;
}
const raw = (file: SourceFile) => new TextDecoder().decode(file.bytes);
/** Each additional format declares its upload hints and reader together. */
export const SOURCE_FILE_FORMATS: readonly Format[] = [
  { extensions: ["zip"], contentType: "application/zip", group: "archives", inFolder: false, expand: (file) => readZip(file.bytes) },
  { extensions: ["eml"], contentType: "message/rfc822", group: "email", read: (file) => readEmail(raw(file)).text },
  { extensions: ["mbox"], contentType: "application/mbox", group: "email", inFolder: false, expand: (file) => splitMbox(raw(file)).map((text, i) => ({ name: `message-${i + 1}.eml`, bytes: new TextEncoder().encode(text).buffer })) },
  { extensions: ["srt"], contentType: "application/x-subrip", group: "transcripts", read: (file) => readSubtitles(raw(file)) },
  { extensions: ["vtt"], contentType: "text/vtt", group: "transcripts", read: (file) => readSubtitles(raw(file)) },
  { extensions: ["tex"], contentType: "application/x-tex", group: "docs", read: (file) => readLatex(raw(file)) },
  { extensions: ["rtf"], contentType: "application/rtf", group: "docs", read: (file) => readRtf(raw(file)) },
  ...[ ["odt", "text", "docs"], ["odp", "presentation", "slides"], ["ods", "spreadsheet", "spreadsheets"] ].map(([extension, kind, group]): Format => ({ extensions: [extension], contentType: `application/vnd.oasis.opendocument.${kind}`, group, read: (file) => readOpenDocument(file.bytes, extension) })),
];
export function sourceFileFormat(file: Pick<SourceFile, "contentType" | "filename">): Format | undefined {
  const extension = file.filename?.split(".").pop()?.toLowerCase();
  return SOURCE_FILE_FORMATS.find((format) => format.extensions.includes(extension ?? "")) ?? SOURCE_FILE_FORMATS.find((format) => format.contentType === file.contentType.split(";")[0].toLowerCase());
}
export async function readSourceFile(file: SourceFile): Promise<ModuleExtraction | undefined> {
  const format = sourceFileFormat(file);
  if (!format?.read) return undefined;
  try {
    if (file.bytes.byteLength > MAX_UPLOAD_BYTES) throw new Error("This file is too large to read.");
    const result = await format.read(file);
    const { text, limitations } = typeof result === "string" ? { text: result, limitations: [] } : result;
    return { text, metadata: { extraction: `file-${format.extensions[0]}` }, accessLevel: text ? limitations.length ? "partial" : "full" : "none", depthCap: text.length > 4000 ? "deep" : "light", limitations };
  } catch (error) {
    return { text: "", accessLevel: "none", metadata: { extraction: "file-unparsed" }, limitations: [error instanceof Error ? error.message : "This file could not be read."] };
  }
}
/** Expands only containers, never recursively opens nested archives. */
export async function expandSourceFile(file: SourceFile): Promise<ArchiveFile[] | undefined> {
  const format = sourceFileFormat(file);
  if (format?.expand) return format.expand(file);
  return undefined;
}
export function emailAttachments(file: SourceFile): ArchiveFile[] {
  if (sourceFileFormat(file)?.extensions[0] !== "eml") return [];
  return readEmail(raw(file)).attachments.filter((attachment) => safeArchivePath(attachment.name));
}
