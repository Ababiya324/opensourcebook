/**
 * What is read on this computer with no key and nothing extra to start (#64): a scan's and a photo's words, a
 * YouTube video's captions straight from YouTube, any video site's captions from yt-dlp, and a recording's speech.
 * Every tool on this computer is a fake here (the launcher's own tests run the real ones), so all of it is offline.
 */
import { describe, expect, it, vi } from "vitest";
import { AssetStore, assetKeyForId } from "../src/assets";
import { createSourceExtractor } from "../src/extract";
import { AUTOMATIC_CAPTIONS, paragraphs, parseCaptionTrack, youTubeVideoId } from "../src/extract/captions";
import { WORDS_ONLY } from "../src/extract/image";
import { READ_FROM_SCAN, SCAN_NOT_READ } from "../src/extract/pdf";
import { VIDEO_TITLE_AND_DESCRIPTION_ONLY } from "../src/extract/video";
import { LocalToolsClient, timedLines, type LocalTools, type ToolAnswer, type VideoCaptions } from "../src/local-tools";
import { PAGE_BREAK, type FetchLike, type SourceEnvelope } from "../src/types";
import { FakeR2Bucket } from "./support/fake-r2";
import { toArrayBuffer } from "./support/build-files";

const MISSING = (message: string) => ({ ok: false as const, missing: true, message });

function tools(parts: Partial<LocalTools> = {}): LocalTools {
  return {
    render: parts.render ?? (async () => undefined),
    ocr: parts.ocr ?? (async () => MISSING("No text reading here.")),
    transcribe: parts.transcribe ?? (async () => MISSING("No speech to text here.")),
    captions: parts.captions ?? (async () => MISSING("No yt-dlp here.")),
  };
}

/** A PDF whose pages carry the given text (empty for a scanned page). */
function pdfOf(pages: string[]): Uint8Array {
  const objects: string[] = ["<< /Type /Catalog /Pages 2 0 R >>", ""];
  const font = 3 + pages.length * 2;
  const kids: string[] = [];
  pages.forEach((text, index) => {
    const page = 3 + index * 2;
    kids.push(`${page} 0 R`);
    const stream = text ? `BT /F1 12 Tf 72 720 Td (${text}) Tj ET` : "q Q";
    objects[page - 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${page + 1} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`;
    objects[page] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`;
  objects[font - 1] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(1)]);

function upload(bytes: Uint8Array, contentType: string, filename: string, local?: LocalTools, store?: AssetStore): Promise<SourceEnvelope> {
  return createSourceExtractor(local ? { local } : {}).extract({ sourceText: "", sourceKind: "text", uploadBytes: { bytes: toArrayBuffer(bytes), contentType, filename }, ...(store ? { assetStore: store } : {}) });
}

async function fileText(bucket: FakeR2Bucket, url: string): Promise<string> {
  const object = await bucket.get(assetKeyForId(url.split("/").pop()!));
  return new TextDecoder().decode(await object!.arrayBuffer());
}

describe("a scanned PDF", () => {
  it("is read from the pictures of its pages on this computer, pages kept apart", async () => {
    const ocr = vi.fn(async (_bytes: ArrayBuffer, _type: string): Promise<ToolAnswer<{ pages: string[]; tool: string }>> => ({ ok: true, value: { pages: ["Photosynthesis turns light into sugar.", "Chlorophyll absorbs red and blue light."], tool: "macos-vision" } }));
    const envelope = await upload(pdfOf(["", ""]), "application/pdf", "scan.pdf", tools({ ocr }));
    expect(ocr).toHaveBeenCalledTimes(1);
    expect(ocr.mock.calls[0]![1]).toBe("application/pdf");
    expect(envelope.text).toBe(`Photosynthesis turns light into sugar.${PAGE_BREAK}Chlorophyll absorbs red and blue light.`);
    expect(envelope.accessLevel).toBe("full");
    expect(envelope.metadata.extraction).toBe("local-ocr");
    expect(envelope.limitations).toEqual([READ_FROM_SCAN]);
  });

  it("says what this computer needs when it has no text reading", async () => {
    const envelope = await upload(pdfOf([""]), "application/pdf", "scan.pdf", tools({ ocr: async () => MISSING("Install Tesseract to read scans on this computer.") }));
    expect(envelope.limitations).toEqual([`${SCAN_NOT_READ} Install Tesseract to read scans on this computer.`]);
    expect(envelope.accessLevel).toBe("metadata");
  });

  it("with its own text is never sent to be read from pictures", async () => {
    const ocr = vi.fn(async () => MISSING("x"));
    const envelope = await upload(pdfOf(["The heart has four chambers and two loops of blood."]), "application/pdf", "notes.pdf", tools({ ocr }));
    expect(ocr).not.toHaveBeenCalled();
    expect(envelope.text).toContain("four chambers");
  });

  it("reads as before when deployed, with no tools of this computer", async () => {
    const envelope = await upload(pdfOf([""]), "application/pdf", "scan.pdf");
    expect(envelope.limitations).toEqual([SCAN_NOT_READ]);
  });
});

describe("a photo of notes", () => {
  it("is read for its words on this computer when no model describes pictures", async () => {
    const ocr = vi.fn(async (_bytes: ArrayBuffer, _type: string): Promise<ToolAnswer<{ pages: string[]; tool: string }>> => ({ ok: true, value: { pages: ["Mitosis: one cell becomes two.\nMeiosis: one cell becomes four."], tool: "tesseract" } }));
    const envelope = await upload(PNG, "image/png", "notes.png", tools({ ocr }));
    expect(ocr.mock.calls[0]![1]).toBe("image/png");
    expect(envelope.text).toBe("Mitosis: one cell becomes two.\nMeiosis: one cell becomes four.");
    expect(envelope.accessLevel).toBe("partial");
    expect(envelope.metadata.extraction).toBe("image-local-ocr");
    expect(envelope.limitations).toContain(WORDS_ONLY);
  });

  it("says what this computer needs when it has no text reading", async () => {
    const envelope = await upload(PNG, "image/png", "notes.png", tools({ ocr: async () => MISSING("Install Tesseract to read the words in pictures.") }));
    expect(envelope.limitations).toContain("What this picture shows was not read. Install Tesseract to read the words in pictures.");
  });
});

const VIDEO = "dQw4w9WgXcQ";
const WATCH = `https://www.youtube.com/watch?v=${VIDEO}&hl=en&bpctr=9999999999&has_verified=1`;
const playerResponse = (tracks: unknown[]) =>
  JSON.stringify({
    playabilityStatus: { status: "OK" },
    videoDetails: { videoId: VIDEO, title: "How cells divide", author: "Biology Class", lengthSeconds: "754", shortDescription: "Mitosis, step by step." },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks } },
  });
const watchPage = (tracks: unknown[]) => `<html><script>var ytcfg={"INNERTUBE_API_KEY":"KEY123"};var ytInitialPlayerResponse = ${playerResponse(tracks)};var meta = {};</script></html>`;
const json3 = (events: Array<[number, number, string]>) => JSON.stringify({ events: events.map(([t, d, text]) => ({ tStartMs: t, dDurationMs: d, segs: [{ utf8: text }] })) });

function youtube(answers: Record<string, (init?: RequestInit) => Response>) {
  const asked: string[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = String(input);
    asked.push(`${init?.method ?? "GET"} ${url}`);
    const answer = answers[url];
    return answer ? answer(init) : new Response("not found", { status: 404 });
  };
  return { asked, fetchImpl };
}

const readVideo = (fetchImpl: FetchLike, extra: { local?: LocalTools; store?: AssetStore } = {}) =>
  createSourceExtractor(extra.local ? { local: extra.local } : {}).extract({ sourceText: "", sourceURL: `https://youtu.be/${VIDEO}`, sourceKind: "web", fetchImpl, ...(extra.store ? { assetStore: extra.store } : {}) });

describe("a YouTube link, with nothing set up", () => {
  it("is read from the captions YouTube publishes, a person's own track first, and keeps them with their times", async () => {
    const bucket = new FakeR2Bucket();
    const { asked, fetchImpl } = youtube({
      [WATCH]: () => new Response(watchPage([
        { baseUrl: "https://www.youtube.com/api/timedtext?v=x&lang=en&kind=asr", languageCode: "en", kind: "asr" },
        { baseUrl: "https://www.youtube.com/api/timedtext?v=x&lang=en", languageCode: "en" },
      ])),
      "https://www.youtube.com/api/timedtext?v=x&lang=en&fmt=json3": () => new Response(json3([[1_000, 3_000, "Cells divide in two ways."], [4_500, 2_000, "Mitosis makes two cells."], [70_000, 2_000, "Meiosis makes four."]])),
    });
    const envelope = await readVideo(fetchImpl, { store: new AssetStore(bucket) });
    expect(asked.some((line) => line.includes("kind=asr"))).toBe(false);
    expect(envelope).toMatchObject({ kind: "youtube", title: "How cells divide", author: "Biology Class", accessLevel: "full" });
    expect(envelope.text).toBe("Cells divide in two ways. Mitosis makes two cells.\n\nMeiosis makes four.");
    expect(envelope.metadata).toMatchObject({ extraction: "youtube-captions", transcriptSource: "manual", durationText: "12:34", language: "en" });
    expect(envelope.limitations).toEqual([]);
    expect(envelope.files?.[0]).toMatchObject({ name: "How cells divide.md", role: "text" });
    const markdown = await fileText(bucket, envelope.files![0]!.url);
    expect(markdown).toContain("[0:01] Cells divide in two ways.");
    expect(markdown).toContain("[1:10] Meiosis makes four.");
    expect(markdown).toContain("Mitosis, step by step.");
  });

  it("asks for the app's caption tracks when the web player's are held back, and reads timed text XML", async () => {
    let posted: unknown;
    const youtubeAsked = youtube({
      [WATCH]: () => new Response(watchPage([{ baseUrl: "https://www.youtube.com/api/timedtext?v=x&lang=en&kind=asr&exp=xwmhp%2Cxpe", languageCode: "en", kind: "asr" }])),
      "https://www.youtube.com/youtubei/v1/player?key=KEY123&prettyPrint=false": (init) => {
        posted = JSON.parse(String(init?.body));
        return Response.json(JSON.parse(playerResponse([{ baseUrl: "https://www.youtube.com/api/timedtext?v=x&lang=en&kind=asr&c=ANDROID", languageCode: "en", kind: "asr" }])));
      },
      "https://www.youtube.com/api/timedtext?v=x&lang=en&kind=asr&c=ANDROID&fmt=json3": () => new Response(`<?xml version="1.0"?><transcript><text start="0.5" dur="2">so cells divide</text><text start="2.5" dur="2">so cells divide in two ways</text><text start="5" dur="1">it&amp;#39;s neat</text></transcript>`),
    });
    const fetchImpl = youtubeAsked.fetchImpl;
    const { asked } = youtubeAsked;
    const envelope = await readVideo(fetchImpl);
    expect(asked.some((line) => line.includes("xpe"))).toBe(false);
    expect(posted).toMatchObject({ videoId: VIDEO, context: { client: { clientName: "ANDROID" } } });
    expect(envelope.text).toBe("so cells divide in two ways it's neat");
    expect(envelope.metadata.transcriptSource).toBe("automatic");
    expect(envelope.limitations).toEqual([AUTOMATIC_CAPTIONS]);
  });

  it("falls back to this computer's yt-dlp, keeping what the watch page said", async () => {
    const captions = vi.fn(async (): Promise<ToolAnswer<VideoCaptions>> => ({ ok: true, value: { segments: timedLines([{ startMs: 0, endMs: 2_000, text: "Hello class." }]), tool: "yt-dlp", automatic: true } }));
    const { fetchImpl } = youtube({ [WATCH]: () => new Response(watchPage([])) });
    const envelope = await readVideo(fetchImpl, { local: tools({ captions }) });
    expect(captions).toHaveBeenCalledWith(`https://youtu.be/${VIDEO}`);
    expect(envelope).toMatchObject({ title: "How cells divide", text: "Hello class.", accessLevel: "full" });
    expect(envelope.metadata.extraction).toBe("local-captions");
  });

  it("without captions anywhere, keeps the watch page's title, description and length, and says only those were read", async () => {
    const { fetchImpl } = youtube({ [WATCH]: () => new Response(watchPage([])) });
    const envelope = await readVideo(fetchImpl, { local: tools() });
    expect(envelope).toMatchObject({ title: "How cells divide", accessLevel: "metadata" });
    expect(envelope.text).toContain("Mitosis, step by step.");
    expect(envelope.metadata).toMatchObject({ extraction: "youtube-page", durationText: "12:34" });
    expect(envelope.limitations).toEqual([VIDEO_TITLE_AND_DESCRIPTION_ONLY]);
  });

  it("knows a video's id in every link form", () => {
    for (const url of [`https://youtu.be/${VIDEO}?t=3`, `https://www.youtube.com/watch?v=${VIDEO}&list=x`, `https://m.youtube.com/watch?v=${VIDEO}`, `https://www.youtube.com/shorts/${VIDEO}`, `https://www.youtube.com/embed/${VIDEO}`, `https://www.youtube.com/live/${VIDEO}`]) expect(youTubeVideoId(url), url).toBe(VIDEO);
    expect(youTubeVideoId("https://www.youtube.com/@channel")).toBeUndefined();
    expect(youTubeVideoId("https://example.com/watch?v=dQw4w9WgXcQ")).toBeUndefined();
  });

  it("reads every caption form and makes paragraphs at pauses", () => {
    expect(parseCaptionTrack(`<timedtext><body><p t="1200" d="800"><s>Hello</s><s> there</s></p></body></timedtext>`)).toEqual([{ startMs: 1200, endMs: 2000, text: "Hello there" }]);
    expect(parseCaptionTrack("")).toEqual([]);
    expect(paragraphs(timedLines([{ startMs: 0, endMs: 1000, text: "One." }, { startMs: 1000, endMs: 2000, text: "[Music]" }, { startMs: 9000, endMs: 10000, text: "Two." }]))).toBe("One.\n\nTwo.");
  });
});

describe("a video on another site", () => {
  const lecture = (): Promise<ToolAnswer<VideoCaptions>> => Promise.resolve({ ok: true, value: { segments: timedLines([{ startMs: 0, endMs: 4_000, text: "In this lecture we cover enzymes." }]), tool: "yt-dlp" } });

  it("whose page says it is a video is read for its words by this computer's yt-dlp", async () => {
    const url = "https://videos.example.org/lecture/42";
    const page = `<html><head><title>Enzymes</title><meta property="og:type" content="video.other"><meta property="og:title" content="Enzymes, lecture 4"></head><body><div id="player"></div></body></html>`;
    const captions = vi.fn(lecture);
    const fetchImpl: FetchLike = async (input) => (String(input) === url ? new Response(page, { headers: { "content-type": "text/html" } }) : new Response("", { status: 404 }));
    const envelope = await createSourceExtractor({ local: tools({ captions }) }).extract({ sourceText: "", sourceURL: url, sourceKind: "web", fetchImpl });
    expect(captions).toHaveBeenCalledWith(url);
    expect(envelope).toMatchObject({ text: "In this lecture we cover enzymes.", title: "Enzymes, lecture 4", accessLevel: "full" });
  });

  it("on a social site is read the same way", async () => {
    const url = "https://www.tiktok.com/@teacher/video/123";
    const captions = vi.fn(lecture);
    const envelope = await createSourceExtractor({ local: tools({ captions }) }).extract({ sourceText: "", sourceURL: url, sourceKind: "web", fetchImpl: async () => new Response("", { status: 404 }) });
    expect(envelope).toMatchObject({ kind: "social", text: "In this lecture we cover enzymes.", accessLevel: "full" });
  });
});

describe("a recording", () => {
  const MP3 = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, ...new Array(256).fill(0)]);

  it("is turned into text by this computer's speech model, and keeps its transcript with times", async () => {
    const bucket = new FakeR2Bucket();
    const transcribe = vi.fn(async () => ({ ok: true as const, value: { text: "x", segments: timedLines([{ startMs: 0, endMs: 3_000, text: "Welcome to the lecture." }, { startMs: 3_000, endMs: 6_000, text: "Today: the heart." }]), language: "en", tool: "whisper.cpp" } }));
    const envelope = await upload(MP3, "audio/mpeg", "Lecture 3.mp3", tools({ transcribe }), new AssetStore(bucket));
    expect(transcribe).toHaveBeenCalledWith(expect.any(ArrayBuffer), "audio/mpeg", "Lecture 3.mp3");
    expect(envelope.text).toBe("Welcome to the lecture. Today: the heart.");
    expect(envelope.accessLevel).toBe("full");
    expect(envelope.metadata).toMatchObject({ extraction: "audio-transcription", transcriptionSource: "whisper.cpp", language: "en" });
    expect(envelope.files?.[0]?.name).toBe("Lecture 3 transcript.md");
    expect(await fileText(bucket, envelope.files![0]!.url)).toContain("[0:03] Today: the heart.");
  });

  it("says what this computer needs when it has no speech model", async () => {
    const envelope = await upload(MP3, "audio/mpeg", "talk.mp3", tools({ transcribe: async () => MISSING("Install whisper.cpp to turn speech into text on this computer.") }));
    expect(envelope.limitations).toContain("The audio's words were not read. Install whisper.cpp to turn speech into text on this computer.");
  });

  it("on video is turned into text the same way", async () => {
    const transcribe = vi.fn(async () => ({ ok: true as const, value: { text: "", segments: timedLines([{ startMs: 0, endMs: 65_000, text: "Good morning, everyone." }]), tool: "whisper" } }));
    const envelope = await upload(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]), "video/mp4", "meeting.mp4", tools({ transcribe }));
    expect(transcribe).toHaveBeenCalledWith(expect.any(ArrayBuffer), "video/mp4", "meeting.mp4");
    expect(envelope).toMatchObject({ text: "Good morning, everyone.", accessLevel: "full" });
    expect(envelope.metadata).toMatchObject({ extraction: "video-transcription", durationText: "1:05" });
  });

  it("on video says what this computer needs, and reads as before when deployed", async () => {
    const missing = await upload(new Uint8Array(8), "video/mp4", "meeting.mp4", tools());
    expect(missing.limitations).toEqual(["What is said in this video was not read. No speech to text here."]);
    const deployed = await upload(new Uint8Array(8), "video/mp4", "meeting.mp4");
    expect(deployed.metadata.extraction).toBe("upload-video-metadata");
    expect(deployed.limitations[0]).toMatch(/not read yet/);
  });
});

describe("the launcher's reading tools, as the engine asks them", () => {
  it("send the file's bytes with its type, name and the engine's token, and read the answers", async () => {
    const calls: Array<{ url: string; headers: Headers; body: unknown }> = [];
    const answers: Record<string, Response> = {
      "/tools/ocr": Response.json({ pages: ["one", 2, "three"], tool: "tesseract" }),
      "/tools/transcribe": Response.json({ segments: [{ startMs: 5, endMs: 1, text: " a  b " }, { startMs: -1, text: "bad" }], language: "en", tool: "whisper.cpp" }),
      "/tools/captions": Response.json({ title: "T", durationSeconds: 61, segments: [{ startMs: 0, endMs: 10, text: "x" }], automatic: true, tool: "yt-dlp" }),
    };
    const client = new LocalToolsClient({ url: "http://127.0.0.1:9/", token: "tok" }, async (input, init) => {
      const path = new URL(String(input)).pathname;
      calls.push({ url: String(input), headers: new Headers(init?.headers), body: init?.body });
      return answers[path]!;
    });
    const ocr = await client.ocr(new Uint8Array([1, 2]).buffer, "image/png");
    expect(ocr).toEqual({ ok: true, value: { pages: ["one", "", "three"], tool: "tesseract" } });
    expect(calls[0]!.headers.get("content-type")).toBe("image/png");
    expect(calls[0]!.headers.get("x-files-token")).toBe("tok");
    const transcript = await client.transcribe(new Uint8Array([1]).buffer, "audio/mpeg", "Lecture 3.mp3");
    expect(calls[1]!.headers.get("x-file-name")).toBe("Lecture%203.mp3");
    expect(transcript).toEqual({ ok: true, value: { text: "a b", segments: [{ startMs: 5, endMs: 5, text: "a b" }], language: "en", tool: "whisper.cpp" } });
    expect(await client.captions("https://vimeo.com/1")).toEqual({ ok: true, value: { title: "T", durationSeconds: 61, segments: [{ startMs: 0, endMs: 10, text: "x" }], automatic: true, tool: "yt-dlp" } });
  });

  it("say when a tool is missing, when the launcher is older, and when it does not answer", async () => {
    const missing = new LocalToolsClient({ url: "http://127.0.0.1:9", token: "t" }, async () => Response.json({ error: "no_tool", message: "Install it." }, { status: 501 }));
    expect(await missing.ocr(new ArrayBuffer(1), "image/png")).toEqual({ ok: false, missing: true, message: "Install it." });
    const older = new LocalToolsClient({ url: "http://127.0.0.1:9", token: "t" }, async () => Response.json({ error: "not_found", message: "No such route." }, { status: 404 }));
    expect((await older.captions("https://x.org")).ok).toBe(false);
    const silent = new LocalToolsClient({ url: "http://127.0.0.1:9", token: "t" }, async () => {
      throw new Error("refused");
    });
    expect(await silent.transcribe(new ArrayBuffer(1), "audio/wav")).toMatchObject({ ok: false, missing: false });
    const failed = new LocalToolsClient({ url: "http://127.0.0.1:9", token: "t" }, async () => Response.json({ error: "tool_failed", message: "It broke." }, { status: 502 }));
    expect(await failed.ocr(new ArrayBuffer(1), "image/png")).toEqual({ ok: false, missing: false, message: "It broke." });
  });
});
