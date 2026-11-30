import { DRIVE_HOSTS } from "../kinds";
import { FOLDER_LINK, NOT_SHARED, type SharedFileLink } from "./shared-file";

export { FOLDER_LINK, NOT_SHARED };

/**
 * Google Drive, Docs, Slides and Sheets links shared with anyone who has
 * the link. Open Sourcebook does not sign in to Drive: a link is turned into the file's
 * own public export (a PDF for a document or slides, so pages are kept and
 * a cite opens its page; a spreadsheet file for a sheet; the file itself for
 * a Drive file), fetched through the same address checks as every link,
 * and read by the same code as an uploaded file of that type
 * (`shared-file.ts`). A link that is not shared that way, or a folder, says
 * in one plain line what to do.
 */

export type DriveLink =
  | { kind: "document" | "slides" | "sheet" | "file"; id: string; exportURL: string }
  | { kind: "folder" };

const ID = "[A-Za-z0-9_-]{10,}";

/**
 * What a Drive or Docs link points at, and where its public export is.
 * Undefined for a link on those hosts that is neither a file nor a folder
 * (a form, a page published to the web): those are read as any web page.
 */
export function driveLink(raw: string): DriveLink | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase();
  if (!DRIVE_HOSTS.has(host)) return undefined;
  const path = url.pathname;
  if (host === "docs.google.com") {
    const match = new RegExp(`^/(document|presentation|spreadsheets)/(?:u/\\d+/)?d/(${ID})(?:/|$)`).exec(path);
    if (!match) return undefined;
    const app = match[1] as "document" | "presentation" | "spreadsheets";
    const id = match[2]!;
    const format = app === "spreadsheets" ? "xlsx" : "pdf";
    return { kind: app === "document" ? "document" : app === "presentation" ? "slides" : "sheet", id, exportURL: `https://docs.google.com/${app}/d/${id}/export?format=${format}` };
  }
  if (/^\/(?:drive\/(?:u\/\d+\/)?)?folders\//.test(path) || path === "/folderview" || path.startsWith("/embeddedfolderview")) return { kind: "folder" };
  const fileId = new RegExp(`^/file/(?:u/\\d+/)?d/(${ID})(?:/|$)`).exec(path)?.[1] ?? (/^\/(open|uc|download)$/.test(path) ? url.searchParams.get("id") : null);
  if (!fileId || !new RegExp(`^${ID}$`).test(fileId)) return undefined;
  return { kind: "file", id: fileId, exportURL: `https://drive.usercontent.google.com/download?id=${fileId}&export=download` };
}

/** A Drive or Docs link as a shared file: its export, and the type a document's or a deck's export is. */
export function driveSharedLink(raw: string): SharedFileLink | undefined {
  const link = driveLink(raw);
  if (!link) return undefined;
  if (link.kind === "folder") return { service: "drive", kind: "folder" };
  return {
    service: "drive",
    kind: link.kind,
    downloadURL: link.exportURL,
    // A document's or a deck's export is its PDF, whatever type the answer declares.
    ...(link.kind === "document" || link.kind === "slides" ? { contentType: "application/pdf" } : {}),
  };
}
