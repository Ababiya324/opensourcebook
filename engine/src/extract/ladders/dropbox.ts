import type { SharedFileLink } from "./shared-file";

/**
 * Dropbox links shared with anyone who has the link. A shared file's link opens a preview page; the same link with
 * `dl=1` downloads the file itself, so that is what is read (`shared-file.ts`). Every other part of the link stays
 * as it was: `rlkey` (and `st`) are what lets a newer shared link open at all. A shared folder, or a link to a
 * person's own files that is not shared, says so in one plain line.
 */

export const DROPBOX_HOSTS = new Set(["dropbox.com", "www.dropbox.com", "dl.dropbox.com", "dl.dropboxusercontent.com"]);

/** What a Dropbox link points at and where its file downloads from; undefined for any other link. */
export function dropboxLink(raw: string): SharedFileLink | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase();
  if (!DROPBOX_HOSTS.has(host) || (url.protocol !== "https:" && url.protocol !== "http:")) return undefined;
  const parts = url.pathname.split("/").filter(Boolean);
  const [first, second] = parts;
  if ((first === "scl" && second === "fo") || first === "sh") return { service: "dropbox", kind: "folder" };
  if (first === "home" || first === "work" || first === "preview") return { service: "dropbox", kind: "unshared" };
  // A shared file: /s/<id>/<name> (older links) or /scl/fi/<id>/<name> (newer ones, which need their rlkey).
  const named = first === "s" ? parts.slice(2) : first === "scl" && second === "fi" ? parts.slice(3) : undefined;
  if (!named || (first === "s" && !parts[1]) || (first === "scl" && !parts[2])) return undefined;
  const download = new URL(url.href);
  download.protocol = "https:";
  download.hash = "";
  if (host === "dropbox.com" || host === "dl.dropbox.com") download.hostname = "www.dropbox.com";
  download.searchParams.delete("raw");
  download.searchParams.set("dl", "1");
  const filename = named.length ? safeDecode(named[named.length - 1]!) : undefined;
  return { service: "dropbox", kind: "file", downloadURL: download.href, ...(filename ? { filename } : {}) };
}

function safeDecode(part: string): string | undefined {
  try {
    return decodeURIComponent(part).slice(0, 256) || undefined;
  } catch {
    return undefined;
  }
}
