import type { SourceExtraction } from "../../api/types";
import { mediaUrl } from "../../player/media";
import { t } from "../../strings";
import type { SavedSourceFile } from "./SavedFilesBar";

/**
 * The files the engine kept for a source, as the saved files bar lists them:
 * its real files (a page as served, its text as Markdown, the file a link
 * downloads) and a podcast episode's kept audio, each through the /api proxy.
 * One the engine did not keep (a remote address) is listed without a link.
 */
export function savedFiles(extraction: Pick<SourceExtraction, "files" | "assets">, title: string): SavedSourceFile[] {
  // A page's kept pictures go with the page and its Markdown, not one by one.
  const files = (extraction.files ?? []).filter((f) => f.role !== "picture").map((f) => withUrl({ name: f.name, mime: f.contentType, size: f.byteLength }, f.url));
  const audio = (extraction.assets ?? [])
    .filter((a) => a.kind === "audio")
    .map((a) => withUrl({ name: a.caption?.trim() || t("sourceViewer.audioName", { title }), mime: a.contentType ?? "audio/mpeg" }, a.url));
  return [...files, ...audio];
}

function withUrl(file: SavedSourceFile, url: string): SavedSourceFile {
  const kept = mediaUrl(url);
  return kept ? { ...file, url: kept } : file;
}
