import { paperName } from "./paperName";

/**
 * What a typed or pasted link is, in a few plain words, as the engine's readers would take it: a DOI, an arXiv
 * paper, a Zotero item, a GitHub repo, a Dropbox file, a podcast or feed, YouTube, Google Drive or a web page.
 * Only the shape is looked at, on this computer; the engine still decides when it reads it. Undefined while the
 * text is not yet any of these.
 */
export function linkKind(value: string): string | undefined {
  const raw = value.trim();
  if (!raw || /\s/.test(raw)) return undefined;

  const named = paperName(raw);
  if (named) {
    if (/^zotero:/i.test(named)) return "Zotero";
    if (/^(doi:\s*)?10\./i.test(named)) return "DOI";
    return "arXiv paper";
  }

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname;

  if (url.protocol === "http:" && (host === "localhost" || host === "127.0.0.1") && url.port === "23119" && /^\/api\/(users\/0|groups\/\d+)\/items\/[A-Z0-9]{8}\/?$/.test(path)) return "Zotero";
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (!host.includes(".")) return undefined;

  if (host === "doi.org" || host === "dx.doi.org") return /^\/10\.\d{4,9}\/\S+/.test(path) ? "DOI" : "Web page";
  if (host === "arxiv.org" || host === "export.arxiv.org") return /^\/(abs|pdf|html)\/.+/i.test(path) ? "arXiv paper" : "Web page";
  if (host === "github.com") {
    const parts = path.split("/").filter(Boolean);
    if (parts.length >= 2 && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(parts[0]!)) return parts[2] === "blob" ? "GitHub file" : "GitHub repo";
    return "Web page";
  }
  if (["dropbox.com", "dl.dropbox.com", "dl.dropboxusercontent.com"].includes(host)) return "Dropbox file";
  if (host === "podcasts.apple.com" || host === "itunes.apple.com") return "Podcast";
  if (host === "open.spotify.com") return /^\/(intl-[a-z-]+\/)?(show|episode)\//.test(path) ? "Podcast" : "Web page";
  if (["youtube.com", "m.youtube.com", "youtu.be"].includes(host)) return "YouTube";
  if (host === "drive.google.com" || host === "docs.google.com") return "Google Drive";
  if (/(\.rss|\.atom|\/rss|\/feed|\/atom)(\.xml)?\/?$/i.test(path) || /\/feed\.xml$/i.test(path)) return "Podcast or RSS feed";
  return "Web page";
}
