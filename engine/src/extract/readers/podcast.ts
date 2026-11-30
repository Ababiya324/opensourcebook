/**
 * Podcast links (#92). An Apple Podcasts link names a show (and, with `?i=`, one episode); Apple's public lookup (no
 * key) gives the show's feed, which is read by the feed reader. A Spotify link is a best effort: the show's name,
 * from Spotify's own page, is looked up the same way, and a show only on Spotify, with no public feed, says so.
 */
import type { SourceEnvelope } from "../../types";
import { boundedFetch, hostname } from "../../net";
import { metaContent } from "../html";
import { mergeReferences } from "../context";
import { readFeed, same, type EpisodeChoice } from "./feed";
import { readJSON, readTextCapped, type LinkInput, type Reader } from "./reader";

const MAX_FEED_BYTES = 15 * 1024 * 1024;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const APPLE_HOSTS = new Set(["podcasts.apple.com", "itunes.apple.com"]);
const SPOTIFY_HOSTS = new Set(["open.spotify.com"]);

export function applePodcastOf(url: URL): { showId: string; episodeId?: string } | undefined {
  if (!APPLE_HOSTS.has(url.hostname.toLowerCase())) return undefined;
  const show = /\/id(\d{3,15})(?:\/|$)/.exec(url.pathname)?.[1];
  if (!show || !/\/podcast\//.test(url.pathname)) return undefined;
  const episode = url.searchParams.get("i");
  return { showId: show, ...(episode && /^\d{3,20}$/.test(episode) ? { episodeId: episode } : {}) };
}

export function spotifyOf(url: URL): { type: "show" | "episode"; id: string } | undefined {
  if (!SPOTIFY_HOSTS.has(url.hostname.toLowerCase())) return undefined;
  const match = /^\/(?:intl-[a-z-]+\/)?(show|episode)\/([A-Za-z0-9]{10,40})\/?$/.exec(url.pathname);
  return match ? { type: match[1] as "show" | "episode", id: match[2] } : undefined;
}

export const podcastReader: Reader = {
  id: "podcast",
  kindOf: (url) => (applePodcastOf(url) || spotifyOf(url) ? "podcast" : undefined),
  link: (url) => applePodcastOf(url) !== undefined || spotifyOf(url) !== undefined,
  async readLink(input) {
    const url = new URL(input.url);
    const apple = applePodcastOf(url);
    if (apple) return readApple(input, apple.showId, apple.episodeId);
    const spotify = spotifyOf(url);
    return spotify ? readSpotify(input, spotify) : undefined;
  },
};

interface Show {
  name?: string;
  feedURL?: string;
}

async function lookupShow(input: LinkInput, showId: string): Promise<Show | undefined> {
  const answer = await readJSON(await boundedFetch(`https://itunes.apple.com/lookup?id=${showId}&entity=podcast`, input.fetch, { headers: { accept: "application/json" } }, input.ctx.options.timeoutMs));
  const show = results(answer).find((result) => result.kind === "podcast" || result.wrapperType === "track" || result.feedUrl);
  if (!show) return undefined;
  return { ...(str(show.collectionName) ? { name: str(show.collectionName)! } : {}), ...(str(show.feedUrl) ? { feedURL: str(show.feedUrl)! } : {}) };
}

async function lookupEpisode(input: LinkInput, showId: string, episodeId: string): Promise<EpisodeChoice | undefined> {
  const answer = await readJSON(
    await boundedFetch(`https://itunes.apple.com/lookup?id=${showId}&entity=podcastEpisode&limit=300`, input.fetch, { headers: { accept: "application/json" } }, input.ctx.options.timeoutMs),
  );
  const episode = results(answer).find((result) => String(result.trackId) === episodeId);
  if (!episode) return undefined;
  return {
    ...(str(episode.episodeGuid) ? { guid: str(episode.episodeGuid)! } : {}),
    ...(str(episode.trackName) ? { title: str(episode.trackName)! } : {}),
    ...(str(episode.episodeUrl) ? { audioURL: str(episode.episodeUrl)! } : {}),
    ...(str(episode.releaseDate) ? { date: str(episode.releaseDate)! } : {}),
    ...(str(episode.description) ? { notes: str(episode.description)! } : {}),
  };
}

async function readApple(input: LinkInput, showId: string, episodeId?: string): Promise<SourceEnvelope | undefined> {
  const show = await lookupShow(input, showId);
  if (!show) return undefined;
  const choice = episodeId ? await lookupEpisode(input, showId, episodeId) : undefined;
  if (episodeId && !choice) return noFeed(input, show.name, "This episode could not be found in the show's listing.", `Apple lookup has no episode ${episodeId}`);
  return readShowFeed(input, show, choice);
}

async function readShowFeed(input: LinkInput, show: Show, choice: EpisodeChoice | undefined): Promise<SourceEnvelope> {
  if (!show.feedURL) return noFeed(input, show.name, "This show has no public feed, so its episodes could not be read.", "Apple lookup gave no feed URL");
  const raw = await readTextCapped(await boundedFetch(show.feedURL, input.fetch, { headers: { accept: "application/rss+xml, application/xml;q=0.9, */*;q=0.5" } }, input.ctx.options.timeoutMs), MAX_FEED_BYTES);
  const read = raw ? await readFeed(input, raw, show.feedURL, choice) : undefined;
  return read ?? noFeed(input, show.name, "This show's feed could not be read.", `Feed ${show.feedURL} could not be fetched or parsed`);
}

async function readSpotify(input: LinkInput, spotify: { type: "show" | "episode"; id: string }): Promise<SourceEnvelope> {
  const page = await readTextCapped(await boundedFetch(input.url, input.fetch, { headers: { accept: "text/html" } }, input.ctx.options.timeoutMs), MAX_PAGE_BYTES);
  const oembed = await readJSON(await boundedFetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(input.url)}`, input.fetch, { headers: { accept: "application/json" } }, input.ctx.options.timeoutMs));
  const embedTitle = isObject(oembed) ? str(oembed.title) : undefined;
  const pageTitle = page ? metaContent(page, "og:title") : undefined;
  const description = page ? metaContent(page, "og:description") : undefined;
  // An episode's page says which show it is from ("Listen to this episode from <show> on Spotify").
  const showName = spotify.type === "show" ? (embedTitle ?? pageTitle) : description ? /episode from (.+?) on Spotify/i.exec(description)?.[1]?.trim() : undefined;
  const episodeTitle = spotify.type === "episode" ? (embedTitle ?? pageTitle) : undefined;
  if (!showName) return noFeed(input, embedTitle ?? pageTitle, "Spotify did not say which show this is, so it could not be found elsewhere to read.", "No show name on the Spotify page or in its oEmbed");
  const search = await readJSON(
    await boundedFetch(`https://itunes.apple.com/search?media=podcast&entity=podcast&limit=10&term=${encodeURIComponent(showName)}`, input.fetch, { headers: { accept: "application/json" } }, input.ctx.options.timeoutMs),
  );
  const match = results(search).find((result) => str(result.collectionName) && same(str(result.collectionName)!, showName));
  if (!match || !str(match.feedUrl)) {
    return noFeed(input, episodeTitle ?? showName, "This show is only on Spotify, with no public feed, so its episodes could not be read.", `No Apple Podcasts listing named "${showName}"`);
  }
  return readShowFeed(input, { name: showName, feedURL: str(match.feedUrl)! }, episodeTitle ? { title: episodeTitle } : undefined);
}

function noFeed(input: LinkInput, title: string | undefined, plain: string, note: string): SourceEnvelope {
  const supplied = input.sourceText.length > 0;
  return {
    originalText: input.sourceText,
    originalURL: input.url,
    canonicalURL: input.url,
    kind: "podcast",
    ...(title ? { title } : {}),
    sourceDomain: hostname(input.url),
    text: [input.sourceText, title ? `# ${title}` : undefined].filter(Boolean).join("\n\n"),
    references: mergeReferences(input.url, []),
    metadata: { extraction: "podcast-no-feed" },
    accessLevel: supplied ? "partial" : title ? "metadata" : "none",
    depthCap: supplied ? "light" : title ? "tiny" : "saveOnly",
    limitations: [plain],
    extractionNotes: [note],
    fetchedAt: input.now(),
  };
}

function results(answer: unknown): Array<Record<string, unknown>> {
  return isObject(answer) && Array.isArray(answer.results) ? answer.results.filter(isObject) : [];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
