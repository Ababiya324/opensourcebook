/**
 * RSS and Atom feeds (#92). A podcast's feed is read as its latest episode (or the one a link names): the show
 * notes, the episode's audio turned into words by the speech model the audio reader uses, and the audio itself kept
 * to play; the episodes before it are listed. Any other feed is read as its latest posts, each with its own words.
 */
import type { AssetRef, SourceEnvelope } from "../../types";
import { boundedFetch, hostname } from "../../net";
import { extractAudioModule } from "../audio";
import { mergeReferences } from "../context";
import { decodeEntities } from "../html";
import { ReadingGaps } from "../limits";
import { depthFor, htmlParagraphs, readTextCapped, type ReadInput, type LinkInput, type Reader } from "./reader";

const MAX_FEED_BYTES = 15 * 1024 * 1024;
const MAX_POSTS = 20;
const MAX_LISTED_EPISODES = 20;
/** An hour and a half of speech at a podcast's usual bit rate. */
const MAX_EPISODE_BYTES = 150 * 1024 * 1024;
const AUDIO_ENDINGS = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)(?:$|[?#])/i;

export interface FeedItem {
  title?: string;
  link?: string;
  guid?: string;
  date?: string;
  /** The item's own words, as HTML or text. */
  body?: string;
  audio?: { url: string; type?: string };
  duration?: string;
}

export interface Feed {
  format: "rss" | "atom";
  title?: string;
  description?: string;
  link?: string;
  author?: string;
  items: FeedItem[];
}

/** Which episode a link names, by any of what it knows of it. */
export interface EpisodeChoice {
  guid?: string;
  title?: string;
  audioURL?: string;
  date?: string;
  notes?: string;
}

export const feedReader: Reader = {
  id: "feed",
  served: (contentType) => /rss|atom/.test(contentType) || /(^|\/)(xml|x-xml)\b|text\/xml/.test(contentType),
  async readLink(input) {
    const raw = await readTextCapped(await boundedFetch(input.url, input.fetch, { headers: { accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.5" } }, input.ctx.options.timeoutMs), MAX_FEED_BYTES);
    if (!raw) return undefined;
    return readFeed(input, raw, input.url);
  },
};

/** A feed's text as an envelope: a podcast's episode, or the latest posts. Undefined when it is not a feed. */
export async function readFeed(input: LinkInput, raw: string, feedURL: string, choice?: EpisodeChoice): Promise<SourceEnvelope | undefined> {
  const feed = parseFeed(raw);
  if (!feed) return undefined;
  const podcast = feed.items.some((item) => item.audio);
  return podcast || choice ? readEpisode(input, feed, feedURL, choice) : readPosts(input, feed, feedURL);
}

async function readEpisode(input: LinkInput, feed: Feed, feedURL: string, choice?: EpisodeChoice): Promise<SourceEnvelope> {
  const found = new ReadingGaps();
  const episodes = feed.items.filter((item) => item.audio);
  let episode = choice ? episodes.find((item) => sameEpisode(item, choice)) : episodes[0];
  if (!episode && choice?.audioURL) {
    // The episode is no longer in the feed (feeds keep only the latest): what the link says of it is enough.
    episode = { ...(choice.title ? { title: choice.title } : {}), ...(choice.date ? { date: choice.date } : {}), ...(choice.notes ? { body: choice.notes } : {}), audio: { url: choice.audioURL } };
  }
  episode ??= episodes[0];
  if (!episode) {
    return notRead(input, feed, feedURL, "This show's feed has no episodes to read.", "Feed has no items with audio");
  }

  const notes = episode.body ? htmlParagraphs(episode.body) : "";
  let transcript: string | undefined;
  let assets: AssetRef[] = [];
  let audioMetadata: Record<string, string> = {};
  if (episode.audio) {
    const audio = await extractAudioModule({
      url: episode.audio.url,
      sourceText: "",
      fetchImpl: input.fetch,
      ...(input.assetStore ? { assetStore: input.assetStore } : {}),
      ...(input.ctx.options.sidecarURL ? { sidecarURL: input.ctx.options.sidecarURL } : {}),
      ...(input.ctx.options.sidecarToken ? { sidecarToken: input.ctx.options.sidecarToken } : {}),
      ...(input.ctx.options.local ? { local: input.ctx.options.local } : {}),
      timeoutMs: Math.max(input.ctx.options.timeoutMs, input.ctx.options.videoTimeoutMs),
      maxBytes: MAX_EPISODE_BYTES,
      maxTextChars: input.ctx.options.maxTextChars,
    });
    if (audio) {
      transcript = audio.text;
      assets = audio.assets ?? [];
      audioMetadata = audio.metadata ?? {};
      found.merge(audio);
    } else {
      found.add("The episode's audio could not be downloaded, so only its show notes were read.", `Episode audio at ${episode.audio.url} could not be fetched as audio within ${MAX_EPISODE_BYTES} bytes`);
    }
  }

  const others = episodes.filter((item) => item !== episode).slice(0, MAX_LISTED_EPISODES);
  const duration = audioMetadata.durationText ?? episode.duration;
  const byline = [feed.title, shortDate(episode.date), duration].filter(Boolean).join(" · ");
  const parts = [
    `# ${episode.title ?? feed.title ?? "Episode"}`,
    byline,
    notes ? `## Show notes\n\n${notes}` : undefined,
    transcript ? `## Transcript\n\n${transcript}` : undefined,
    others.length ? `## More episodes of ${feed.title ?? "this show"}\n\n${others.map((item) => `- ${item.title ?? "Untitled"}${item.date ? ` (${shortDate(item.date)})` : ""}`).join("\n")}` : undefined,
  ].filter(Boolean);
  const text = [input.sourceText, ...parts].filter(Boolean).join("\n\n");
  const accessLevel = transcript ? "full" : notes || input.sourceText ? "partial" : "metadata";
  if (!transcript && !notes) found.add("This episode has no show notes, and its words could not be read.", "Episode has neither notes nor a transcript");
  return {
    originalText: input.sourceText,
    originalURL: input.url,
    canonicalURL: episode.link && /^https?:\/\//i.test(episode.link) ? episode.link : input.url,
    kind: "podcast",
    ...(episode.title ? { title: episode.title } : feed.title ? { title: feed.title } : {}),
    ...(feed.author ?? feed.title ? { author: feed.author ?? feed.title } : {}),
    sourceDomain: hostname(input.url),
    excerpt: (notes || transcript || "").slice(0, 500),
    text,
    references: mergeReferences(input.url, [
      ...(feedURL !== input.url ? [{ url: feedURL, label: "supplemental" as const, relation: "feed" }] : []),
      ...(episode.audio ? [{ url: episode.audio.url, label: "supplemental" as const, relation: "audio" }] : []),
    ]),
    ...(assets.length ? { assets } : {}),
    metadata: {
      ...audioMetadata,
      extraction: transcript ? "podcast-episode" : "podcast-episode-notes",
      feedURL,
      ...(feed.title ? { show: feed.title } : {}),
      ...(episode.audio ? { audioURL: episode.audio.url } : {}),
      ...(duration ? { durationText: duration } : {}),
      episodes: String(episodes.length),
    },
    accessLevel,
    depthCap: transcript ? depthFor(text.length) : notes.length >= 600 ? "medium" : notes ? "light" : "tiny",
    ...found.fields(),
    fetchedAt: input.now(),
  };
}

function readPosts(input: ReadInput & { url: string }, feed: Feed, feedURL: string): SourceEnvelope {
  const found = new ReadingGaps();
  const posts = feed.items.slice(0, MAX_POSTS);
  if (posts.length === 0) return notRead(input, feed, feedURL, "This feed has no posts.", "The feed exposed no entries");
  if (feed.items.length > MAX_POSTS) found.add(`Only the latest ${MAX_POSTS} of this feed's ${feed.items.length} posts were read.`, `Feed: ${feed.items.length} entries, ${MAX_POSTS} read`);
  let withWords = 0;
  const sections = posts.map((post) => {
    const words = post.body ? htmlParagraphs(post.body) : "";
    if (words) withWords += 1;
    const line = [shortDate(post.date), post.link].filter(Boolean).join(" · ");
    return [`## ${post.title ?? "Untitled"}`, line, words].filter(Boolean).join("\n\n");
  });
  if (withWords === 0) found.add("This feed gives only its posts' titles, not their words.", "Feed entries carry no description or content");
  const head = [`# ${feed.title ?? "Feed"}`, feed.description ? htmlParagraphs(feed.description) : undefined].filter(Boolean).join("\n\n");
  const text = [input.sourceText, head, ...sections].filter(Boolean).join("\n\n");
  return {
    originalText: input.sourceText,
    originalURL: input.url,
    canonicalURL: input.url,
    kind: input.kind,
    ...(feed.title ? { title: feed.title } : {}),
    ...(feed.author ? { author: feed.author } : {}),
    sourceDomain: hostname(input.url),
    excerpt: posts.slice(0, 5).map((post) => post.title ?? "Untitled").join(" • "),
    text,
    references: mergeReferences(
      input.url,
      posts.filter((post) => post.link && /^https?:\/\//i.test(post.link)).map((post) => ({ url: post.link!, ...(post.title ? { title: post.title } : {}), label: "supplemental" as const, relation: "post" })),
    ),
    metadata: { extraction: "feed-posts", feedFormat: feed.format, entries: String(feed.items.length), postsRead: String(posts.length) },
    accessLevel: withWords > 0 && feed.items.length <= MAX_POSTS ? "full" : "partial",
    depthCap: depthFor(text.length),
    ...found.fields(),
    fetchedAt: input.now(),
  };
}

function notRead(input: ReadInput & { url: string }, feed: Feed, feedURL: string, plain: string, note: string): SourceEnvelope {
  const text = [input.sourceText, feed.title ? `# ${feed.title}` : undefined, feed.description ? htmlParagraphs(feed.description) : undefined].filter(Boolean).join("\n\n");
  return {
    originalText: input.sourceText,
    originalURL: input.url,
    canonicalURL: input.url,
    kind: input.kind,
    ...(feed.title ? { title: feed.title } : {}),
    sourceDomain: hostname(input.url),
    text,
    references: mergeReferences(input.url, feedURL !== input.url ? [{ url: feedURL, label: "supplemental", relation: "feed" }] : []),
    metadata: { extraction: "feed-empty", feedURL },
    accessLevel: input.sourceText ? "partial" : "metadata",
    depthCap: input.sourceText ? "light" : "tiny",
    limitations: [plain],
    extractionNotes: [note],
    fetchedAt: input.now(),
  };
}

function sameEpisode(item: FeedItem, choice: EpisodeChoice): boolean {
  if (choice.guid && item.guid && item.guid === choice.guid) return true;
  if (choice.audioURL && item.audio && withoutQuery(item.audio.url) === withoutQuery(choice.audioURL)) return true;
  return Boolean(choice.title && item.title && same(item.title, choice.title));
}

export function same(a: string, b: string): boolean {
  const plain = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return plain(a) === plain(b);
}

function withoutQuery(url: string): string {
  return url.split(/[?#]/)[0];
}

function shortDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : value;
}

// ---------------------------------------------------------------------------
// The parser: RSS 2.0 (and RDF), Atom, iTunes tags, enclosures.
// ---------------------------------------------------------------------------

export function parseFeed(raw: string): Feed | undefined {
  const head = raw.slice(0, 4_000);
  const atom = /<feed[\s>]/i.test(head) && !/<rss[\s>]/i.test(head);
  const rss = /<rss[\s>]|<rdf:RDF[\s>]|<channel[\s>]/i.test(head);
  if (!atom && !rss) return undefined;
  const itemPattern = atom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi;
  const first = raw.search(atom ? /<entry[\s>]/i : /<item[\s>]/i);
  const channel = first >= 0 ? raw.slice(0, first) : raw;
  const items: FeedItem[] = [];
  for (const match of raw.matchAll(itemPattern)) {
    const body = match[0];
    const audio = atom ? atomEnclosure(body) : rssEnclosure(body);
    const link = atom ? atomLink(body) : tag(body, "link");
    const date = tag(body, "pubDate") ?? tag(body, "dc:date") ?? tag(body, "published") ?? tag(body, "updated");
    const words = rawTag(body, "content:encoded") ?? rawTag(body, "content") ?? rawTag(body, "description") ?? rawTag(body, "summary") ?? rawTag(body, "itunes:summary");
    items.push({
      ...(tag(body, "title") ? { title: tag(body, "title")! } : {}),
      ...(link ? { link } : {}),
      ...(tag(body, "guid") ?? tag(body, "id") ? { guid: tag(body, "guid") ?? tag(body, "id")! } : {}),
      ...(date ? { date } : {}),
      ...(words ? { body: words } : {}),
      ...(audio ? { audio } : {}),
      ...(tag(body, "itunes:duration") ? { duration: durationText(tag(body, "itunes:duration")!) } : {}),
    });
  }
  // Newest first, whatever order the feed lists them in.
  if (items.every((item) => item.date && Number.isFinite(Date.parse(item.date)))) items.sort((a, b) => Date.parse(b.date!) - Date.parse(a.date!));
  const title = tag(channel, "title");
  const description = rawTag(channel, "description") ?? rawTag(channel, "subtitle") ?? rawTag(channel, "itunes:summary");
  const author = tag(channel, "itunes:author") ?? (atom ? tag(/<author[\s>][\s\S]*?<\/author>/i.exec(channel)?.[0] ?? "", "name") : undefined);
  const link = atom ? atomLink(channel) : tag(channel, "link");
  return { format: atom ? "atom" : "rss", ...(title ? { title } : {}), ...(description ? { description } : {}), ...(author ? { author } : {}), ...(link ? { link } : {}), items };
}

function rssEnclosure(body: string): FeedItem["audio"] {
  for (const match of body.matchAll(/<(?:enclosure|media:content)\b([^>]*)\/?>/gi)) {
    const url = attribute(match[1], "url");
    const type = attribute(match[1], "type");
    if (url && /^https?:\/\//i.test(url) && (type?.startsWith("audio/") || (!type && AUDIO_ENDINGS.test(url)) || (type === "application/octet-stream" && AUDIO_ENDINGS.test(url)))) {
      return { url, ...(type ? { type } : {}) };
    }
  }
  return undefined;
}

function atomEnclosure(body: string): FeedItem["audio"] {
  for (const match of body.matchAll(/<link\b([^>]*)\/?>/gi)) {
    if (attribute(match[1], "rel") !== "enclosure") continue;
    const url = attribute(match[1], "href");
    const type = attribute(match[1], "type");
    if (url && /^https?:\/\//i.test(url) && (type?.startsWith("audio/") || AUDIO_ENDINGS.test(url))) return { url, ...(type ? { type } : {}) };
  }
  return undefined;
}

function atomLink(body: string): string | undefined {
  for (const match of body.matchAll(/<link\b([^>]*)\/?>/gi)) {
    const rel = attribute(match[1], "rel") ?? "alternate";
    if (rel === "alternate") return attribute(match[1], "href");
  }
  return undefined;
}

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(attributes);
  const value = match?.[2] ?? match?.[3];
  return value ? decodeEntities(value).trim() : undefined;
}

/** A tag's inner text with CDATA opened and entities read once more when the HTML inside was escaped. */
function rawTag(xml: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i").exec(xml);
  if (!match?.[1]) return undefined;
  const inner = match[1].trim();
  const opened = inner.startsWith("<![CDATA[") ? inner.replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "") : decodeEntities(inner);
  return opened.trim() || undefined;
}

function tag(xml: string, name: string): string | undefined {
  const inner = rawTag(xml, name);
  const text = inner ? decodeEntities(inner.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : undefined;
  return text || undefined;
}

/** `3725` or `1:02:05` as `1:02:05`. */
function durationText(value: string): string {
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  }
  return value;
}
