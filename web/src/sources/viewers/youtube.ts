const HOSTS = new Set(["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "youtu.be"]);
const ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * The 11-character id of a YouTube video link: `youtube.com/watch?v=…`,
 * `youtu.be/…`, `/shorts/…`, `/embed/…`, `/live/…`. Undefined for any other
 * link, and for a channel or playlist.
 */
export function youtubeId(url: string | undefined): string | undefined {
  const parsed = parse(url);
  if (!parsed) return undefined;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (!HOSTS.has(host)) return undefined;
  const id = host === "youtu.be" ? parsed.pathname.split("/")[1] : parsed.pathname === "/watch" ? parsed.searchParams.get("v") : /^\/(?:shorts|embed|live|v)\/([^/]+)/.exec(parsed.pathname)?.[1];
  return id && ID.test(id) ? id : undefined;
}

/** Where a link says to start, in seconds: `t=90`, `t=1m30s`, `t=1h2m3s` or `start=90`. */
export function youtubeStart(url: string | undefined): number | undefined {
  const parsed = parse(url);
  const t = parsed?.searchParams.get("t") ?? parsed?.searchParams.get("start") ?? parsed?.hash.match(/^#t=(.+)$/)?.[1];
  const m = t ? /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t) : null;
  if (!m || !m[0]) return undefined;
  const seconds = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return seconds > 0 ? seconds : undefined;
}

function parse(url: string | undefined): URL | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : undefined;
  } catch {
    return undefined;
  }
}
