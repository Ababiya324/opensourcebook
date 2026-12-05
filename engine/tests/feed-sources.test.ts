/** RSS feeds and podcasts as sources (#92), read from fixtures with no network. */
import { describe, expect, it } from "vitest";
import { createSourceExtractor } from "../src/extract";
import { readerKind } from "../src/extract/readers";
import { parseFeed } from "../src/extract/readers/feed";
import { applePodcastOf, spotifyOf } from "../src/extract/readers/podcast";
import { guardedFetch } from "../src/guard";
import type { LocalTools } from "../src/local-tools";
import { bytesAnswer, jsonAnswer, routedFetch, textAnswer } from "./fixtures/routes";

const FEED_URL = "https://feeds.example.org/show.xml";
const mp3 = () => new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, ...new Array(64).fill(0xff)]);

const podcastFeed = (audioHost = "https://cdn.example.org") => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
  <title>Small Ideas</title>
  <itunes:author>Ada Lovelace</itunes:author>
  <description>A show about small ideas.</description>
  <item>
    <title>Episode 1: Counting</title>
    <guid>ep-1</guid>
    <pubDate>Mon, 02 Nov 2026 10:00:00 GMT</pubDate>
    <enclosure url="${audioHost}/ep1.mp3" type="audio/mpeg" length="74"/>
    <description>Older episode.</description>
  </item>
  <item>
    <title>Episode 2: Attention</title>
    <guid>ep-2</guid>
    <pubDate>Mon, 09 Nov 2026 10:00:00 GMT</pubDate>
    <itunes:duration>1925</itunes:duration>
    <enclosure url="${audioHost}/ep2.mp3?tracking=1" type="audio/mpeg" length="74"/>
    <content:encoded><![CDATA[<p>In this episode we talk about <b>attention</b>.</p><ul><li>Where it started</li><li>Why it works</li></ul>]]></content:encoded>
  </item>
</channel>
</rss>`;

/** This computer's speech to text, turning any audio into the words given. */
const hearing = (words: string): LocalTools => ({
  render: async () => undefined,
  ocr: async () => ({ ok: false, missing: true, message: "No text reading here." }),
  transcribe: async () => ({ ok: true, value: { text: words, segments: [], language: "en", tool: "whisper.cpp" } }),
  captions: async () => ({ ok: false, missing: true, message: "No yt-dlp here." }),
});

describe("a podcast feed", () => {
  it("reads the latest episode: its show notes, its audio turned into words, and the episodes before it", async () => {
    const fetchImpl = routedFetch({
      [FEED_URL]: textAnswer(podcastFeed(), "application/rss+xml"),
      "https://cdn.example.org/ep2.mp3?tracking=1": bytesAnswer(mp3(), "audio/mpeg"),
    });
    const source = await createSourceExtractor({ local: hearing("Attention lets a model look back at every word.") }).extract({ sourceText: "", sourceURL: FEED_URL, sourceKind: "web", fetchImpl });
    expect(source.kind).toBe("podcast");
    expect(source.title).toBe("Episode 2: Attention");
    expect(source.author).toBe("Ada Lovelace");
    expect(source.text).toContain("Small Ideas · 2026-11-09 · 32:05");
    expect(source.text).toContain("## Show notes\n\nIn this episode we talk about attention.\n\n- Where it started\n- Why it works");
    expect(source.text).toContain("## Transcript\n\nAttention lets a model look back at every word.");
    expect(source.text).toContain("## More episodes of Small Ideas\n\n- Episode 1: Counting (2026-11-02)");
    expect(source.metadata).toMatchObject({ extraction: "podcast-episode", show: "Small Ideas", audioURL: "https://cdn.example.org/ep2.mp3?tracking=1", episodes: "2" });
    expect(source.assets?.[0]).toMatchObject({ kind: "audio", url: "https://cdn.example.org/ep2.mp3?tracking=1" });
    expect(source.accessLevel).toBe("full");
  });

  it("keeps the show notes and says why when the words cannot be heard", async () => {
    const fetchImpl = routedFetch({
      [FEED_URL]: textAnswer(podcastFeed(), "application/rss+xml"),
      "https://cdn.example.org/*": bytesAnswer(mp3(), "audio/mpeg"),
    });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: FEED_URL, sourceKind: "web", fetchImpl });
    expect(source.accessLevel).toBe("partial");
    expect(source.text).toContain("## Show notes");
    expect(source.text).not.toContain("## Transcript");
    expect(source.limitations).toContain("Turning speech into text is not set up, so the audio's words were not read.");
  });

  it("never downloads an episode from an address on this computer or its network", async () => {
    const inner = routedFetch({
      [FEED_URL]: textAnswer(podcastFeed("http://192.168.1.20"), "application/rss+xml"),
      "http://192.168.1.20/*": bytesAnswer(mp3(), "audio/mpeg"),
    });
    const fetchImpl = guardedFetch(inner, { resolve: async () => ["93.184.216.34"] });
    const source = await createSourceExtractor({ local: hearing("never heard") }).extract({ sourceText: "", sourceURL: FEED_URL, sourceKind: "web", fetchImpl });
    expect(inner.asked.some((url) => url.startsWith("http://192.168.1.20"))).toBe(false);
    expect(source.text).not.toContain("never heard");
    expect(source.limitations).toContain("The episode's audio could not be downloaded, so only its show notes were read.");
  });
});

describe("a feed of posts", () => {
  it("reads its latest posts, each with its own words", async () => {
    const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Notes</title><author><name>Grace</name></author>
      <entry><title>First post</title><link href="https://blog.example.org/1"/><updated>2026-11-01T00:00:00Z</updated><content type="html">&lt;p&gt;Hello &amp;amp; welcome.&lt;/p&gt;</content></entry>
      <entry><title>Second post</title><link rel="alternate" href="https://blog.example.org/2"/><updated>2026-11-08T00:00:00Z</updated><summary>More words here.</summary></entry></feed>`;
    const url = "https://blog.example.org/feed.atom";
    const fetchImpl = routedFetch({ [url]: textAnswer(atom, "application/atom+xml") });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: url, sourceKind: "web", fetchImpl });
    expect(source.title).toBe("Notes");
    expect(source.kind).toBe("web");
    expect(source.metadata).toMatchObject({ extraction: "feed-posts", feedFormat: "atom", entries: "2" });
    // Newest first.
    expect(source.text.indexOf("## Second post")).toBeLessThan(source.text.indexOf("## First post"));
    expect(source.text).toContain("Hello & welcome.");
    expect(source.references.map((reference) => reference.url)).toEqual([url, "https://blog.example.org/2", "https://blog.example.org/1"]);
    expect(source.accessLevel).toBe("full");
  });

  it("leaves XML that is not a feed to the plain reader", async () => {
    const url = "https://example.org/data.xml";
    const fetchImpl = routedFetch({ [url]: textAnswer("<?xml version=\"1.0\"?><catalog><book>One</book></catalog>", "application/xml") });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: url, sourceKind: "web", fetchImpl });
    expect(source.metadata.extraction).toBe("plain-xml");
  });

  it("parses RSS and Atom, enclosures and durations", () => {
    const feed = parseFeed(podcastFeed())!;
    expect(feed.format).toBe("rss");
    expect(feed.items.map((item) => item.guid)).toEqual(["ep-2", "ep-1"]);
    expect(feed.items[0].audio).toEqual({ url: "https://cdn.example.org/ep2.mp3?tracking=1", type: "audio/mpeg" });
    expect(feed.items[0].duration).toBe("32:05");
    expect(parseFeed("<html><body>no</body></html>")).toBeUndefined();
  });
});

describe("a podcast link", () => {
  const apple = "https://podcasts.apple.com/us/podcast/small-ideas/id1234567?i=1000600000002";

  it("names a show, and an episode, on Apple Podcasts and Spotify", () => {
    expect(applePodcastOf(new URL(apple))).toEqual({ showId: "1234567", episodeId: "1000600000002" });
    expect(applePodcastOf(new URL("https://podcasts.apple.com/us/podcast/small-ideas/id1234567"))).toEqual({ showId: "1234567" });
    expect(applePodcastOf(new URL("https://podcasts.apple.com/us/browse"))).toBeUndefined();
    expect(spotifyOf(new URL("https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk"))).toEqual({ type: "episode", id: "4rOoJ6Egrf8K2IrywzwOMk" });
    expect(spotifyOf(new URL("https://open.spotify.com/track/4rOoJ6Egrf8K2IrywzwOMk"))).toBeUndefined();
    expect(readerKind(apple)).toBe("podcast");
  });

  it("finds an Apple Podcasts show's feed and reads the episode the link names", async () => {
    const fetchImpl = routedFetch({
      "https://itunes.apple.com/lookup?id=1234567&entity=podcast": jsonAnswer({ results: [{ wrapperType: "track", kind: "podcast", collectionName: "Small Ideas", feedUrl: FEED_URL }] }),
      "https://itunes.apple.com/lookup?id=1234567&entity=podcastEpisode&limit=300": jsonAnswer({
        results: [{ kind: "podcast" }, { trackId: 1000600000002, trackName: "Episode 1: Counting", episodeGuid: "ep-1", episodeUrl: "https://cdn.example.org/ep1.mp3" }],
      }),
      [FEED_URL]: textAnswer(podcastFeed(), "application/rss+xml"),
      "https://cdn.example.org/ep1.mp3": bytesAnswer(mp3(), "audio/mpeg"),
    });
    const source = await createSourceExtractor({ local: hearing("Counting is where it starts.") }).extract({ sourceText: "", sourceURL: apple, sourceKind: "podcast", fetchImpl });
    expect(source.title).toBe("Episode 1: Counting");
    expect(source.text).toContain("Counting is where it starts.");
    expect(source.originalURL).toBe(apple);
    expect(source.metadata.feedURL).toBe(FEED_URL);
  });

  it("finds a Spotify show by its name, and says so when it is only on Spotify", async () => {
    const spotify = "https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk";
    const page = `<html><head><meta property="og:title" content="Episode 2: Attention"><meta property="og:description" content="Listen to this episode from Small Ideas on Spotify. Attention."></head></html>`;
    const found = routedFetch({
      [spotify]: textAnswer(page, "text/html"),
      "https://itunes.apple.com/search*": jsonAnswer({ results: [{ collectionName: "Small ideas", feedUrl: FEED_URL }] }),
      [FEED_URL]: textAnswer(podcastFeed(), "application/rss+xml"),
      "https://cdn.example.org/*": bytesAnswer(mp3(), "audio/mpeg"),
    });
    const source = await createSourceExtractor({ local: hearing("words") }).extract({ sourceText: "", sourceURL: spotify, sourceKind: "podcast", fetchImpl: found });
    expect(source.title).toBe("Episode 2: Attention");
    expect(source.metadata.show).toBe("Small Ideas");

    const only = routedFetch({ [spotify]: textAnswer(page, "text/html"), "https://itunes.apple.com/search*": jsonAnswer({ results: [] }) });
    const exclusive = await createSourceExtractor().extract({ sourceText: "", sourceURL: spotify, sourceKind: "podcast", fetchImpl: only });
    expect(exclusive.accessLevel).toBe("metadata");
    expect(exclusive.limitations).toEqual(["This show is only on Spotify, with no public feed, so its episodes could not be read."]);
  });
});
