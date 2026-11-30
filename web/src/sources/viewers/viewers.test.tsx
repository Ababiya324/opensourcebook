import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Source } from "../../api/types";
import { SourceReader } from "../../project/SourceReader";
import type { Spot } from "../../project/spot";
import { now } from "../../test/fakeEngine";
import { renderWithEngine } from "../../test/renderWithEngine";
import { SOURCE_VIEWERS, viewerFor, type SourceViewer, type ViewerContext } from "./index";

const VIDEO_ID = "dQw4w9WgXcQ";

function detail(source: Partial<Source>, text: string, extraction: Record<string, unknown> = {}) {
  return {
    source: { id: "s1", projectId: "p1", kind: "text", title: "Week 3", createdAt: now, updatedAt: now, ...source },
    extraction: { contentHash: "h", kind: source.kind ?? "text", status: "ready", text, createdAt: now, updatedAt: now, ...extraction },
    chunkCount: 1,
  };
}

/** The reader on one source; `fileType` is the type its own file answers with (none: it has no file). */
function openReader(d: ReturnType<typeof detail>, { spot, fileType }: { spot?: Spot; fileType?: string } = {}) {
  const utils = renderWithEngine(<SourceReader sourceId="s1" views={[]} {...(spot ? { spot } : {})} />, {
    "GET /v1/sources/:id": d,
    ...(fileType ? { "GET /v1/sources/:id/file": () => new Response("bytes", { headers: { "content-type": `${fileType}; charset=binary` } }) } : {}),
  });
  const fileAsked = () => utils.calls.filter((c) => c.path === "/v1/sources/s1/file").length;
  return { ...utils, fileAsked };
}

function reader() {
  return screen.findByRole("region", { name: "Source" });
}

describe("a PDF", () => {
  const pdf = detail({ kind: "pdf", uploadId: "u1" }, "A limit describes where a function heads.\fPage two says more.");

  test("opens on the PDF itself, switches to its text, and keeps the reader's header", async () => {
    const { fileAsked } = openReader(pdf);
    const r = await reader();
    const frame = await within(r).findByTitle("Week 3, PDF");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame).toHaveAttribute("src", "/api/v1/sources/s1/file");
    expect(within(r).getByRole("button", { name: "PDF" })).toHaveAttribute("aria-pressed", "true");
    // The header is as it was: rename and the file's own link.
    expect(within(r).getByRole("button", { name: "Week 3" })).toBeInTheDocument();
    expect(within(r).getByRole("link", { name: "Open the file" })).toHaveAttribute("href", "/api/v1/sources/s1/file");
    expect(within(r).queryByText(/A limit describes/)).not.toBeInTheDocument();

    await userEvent.click(within(r).getByRole("button", { name: "Text" }));
    expect(within(r).getByText(/A limit describes/)).toBeInTheDocument();
    expect(within(r).queryByTitle("Week 3, PDF")).not.toBeInTheDocument();
    // The engine names a PDF, so its file is never asked what it is.
    expect(fileAsked()).toBe(0);
  });

  test("a cite that names a page opens the PDF at that page", async () => {
    openReader(pdf, { spot: { charStart: 0, charEnd: 0, page: 4 } });
    const r = await reader();
    expect(await within(r).findByTitle("Week 3, PDF")).toHaveAttribute("src", "/api/v1/sources/s1/file#page=4");
  });

  test("a cite of words opens the text with them marked, and the PDF beside it still opens at the cited page", async () => {
    openReader(pdf, { spot: { charStart: 0, charEnd: 40, quote: "a limit", n: 2, page: 4 } });
    const r = await reader();
    const mark = await within(r).findByText("A limit");
    expect(mark).toHaveClass("spot");
    expect(mark).toHaveAttribute("data-cite", "2");
    expect(within(r).getByRole("button", { name: "Text" })).toHaveAttribute("aria-pressed", "true");
    expect(within(r).queryByTitle("Week 3, PDF")).not.toBeInTheDocument();

    await userEvent.click(within(r).getByRole("button", { name: "PDF" }));
    expect(within(r).getByTitle("Week 3, PDF")).toHaveAttribute("src", "/api/v1/sources/s1/file#page=4");
  });

  test("a PDF from a link, with no file kept, is its text alone", async () => {
    openReader(detail({ kind: "pdf", url: "https://example.org/notes.pdf" }, "A limit describes where a function heads."));
    const r = await reader();
    expect(await within(r).findByText(/A limit describes/)).toBeInTheDocument();
    expect(within(r).queryByRole("group", { name: "Show" })).not.toBeInTheDocument();
    expect(within(r).getByRole("link", { name: "Open the file" })).toHaveAttribute("href", "https://example.org/notes.pdf");
  });
});

test("a picture shows above the text read from it, opens full size, and the reader still says what could not be read", async () => {
  const limitation = "Only the words in the picture could be read.";
  const { fileAsked } = openReader(detail({ kind: "unknown", uploadId: "u1" }, "Whiteboard: f(x) = x²", { limitations: [limitation] }), { fileType: "image/png" });
  const r = await reader();
  const img = await within(r).findByRole("img", { name: "Week 3" });
  expect(img).toHaveAttribute("src", "/api/v1/sources/s1/file");
  const link = img.closest("a")!;
  expect(link).toHaveAttribute("href", "/api/v1/sources/s1/file");
  expect(link).toHaveAttribute("target", "_blank");
  expect(within(r).getByText(/Whiteboard: f\(x\)/)).toBeInTheDocument();
  expect(within(r).getByText(limitation, { exact: false })).toBeInTheDocument();
  // Above the text, not in its place: no switch.
  expect(within(r).queryByRole("group", { name: "Show" })).not.toBeInTheDocument();
  expect(fileAsked()).toBe(1);
});

test("a picture that fails to load leaves the text alone", async () => {
  openReader(detail({ kind: "unknown", uploadId: "u1" }, "Whiteboard"), { fileType: "image/jpeg" });
  const r = await reader();
  const img = await within(r).findByRole("img", { name: "Week 3" });
  img.dispatchEvent(new Event("error"));
  await vi.waitFor(() => expect(within(r).queryByRole("img")).not.toBeInTheDocument());
  expect(within(r).getByText("Whiteboard")).toBeInTheDocument();
});

describe("a recording", () => {
  const transcript = "[00:00] Welcome to week three.\n[01:23] Limits, first.\nWe met at 10:30 to record this.";

  test("plays above its transcript, and a time in the transcript moves the player there", async () => {
    openReader(detail({ kind: "unknown", uploadId: "u1" }, transcript), { fileType: "audio/mpeg" });
    const r = await reader();
    const audio = (await within(r).findByLabelText("Week 3, sound")) as HTMLAudioElement;
    expect(audio.tagName).toBe("AUDIO");
    expect(audio).toHaveAttribute("src", "/api/v1/sources/s1/file");
    expect(audio).toHaveAttribute("controls");
    const play = vi.spyOn(audio, "play").mockResolvedValue();
    await userEvent.click(within(r).getByRole("button", { name: "Play from 1:23" }));
    expect(audio.currentTime).toBe(83);
    expect(play).toHaveBeenCalled();
    expect(within(r).getByRole("button", { name: "Play from 0:00" })).toHaveTextContent("[00:00]");
    // A time inside a sentence stays words.
    expect(within(r).queryByRole("button", { name: "Play from 10:30" })).not.toBeInTheDocument();
  });

  test("a video plays in a video player, from the moment a cite names", async () => {
    openReader(detail({ kind: "unknown", uploadId: "u1" }, "01:23 The derivative."), { fileType: "video/mp4", spot: { charStart: 0, charEnd: 0, startMs: 83_500 } });
    const r = await reader();
    const video = (await within(r).findByLabelText("Week 3, video")) as HTMLVideoElement;
    expect(video.tagName).toBe("VIDEO");
    expect(video).toHaveAttribute("src", "/api/v1/sources/s1/file#t=83");
    vi.spyOn(video, "play").mockResolvedValue();
    await userEvent.click(within(r).getByRole("button", { name: "Play from 1:23" }));
    expect(video.currentTime).toBe(83);
  });

  test("a cite of a transcript's words still marks them, with its times as buttons inside", async () => {
    openReader(detail({ kind: "unknown", uploadId: "u1" }, transcript), { fileType: "audio/mpeg", spot: { charStart: 31, charEnd: 54 } });
    const r = await reader();
    // The player comes once the file says it is a recording; the text is there before it.
    await within(r).findByLabelText("Week 3, sound");
    const mark = within(r).getByText("Limits, first.", { exact: false });
    expect(mark.closest("mark")).toHaveClass("spot");
    expect(within(mark.closest("mark")!).getByRole("button", { name: "Play from 1:23" })).toBeInTheDocument();
  });
});

describe("a YouTube link", () => {
  const talk = detail({ kind: "youtube", url: `https://www.youtube.com/watch?v=${VIDEO_ID}&t=30` }, "0:00 Intro\n1:23 Limits\n1:02:03 The end");

  test("plays in the privacy-enhanced player above what was read, starting where the link says", async () => {
    const { fileAsked } = openReader(talk);
    const r = await reader();
    const frame = await within(r).findByTitle("Week 3");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame).toHaveAttribute("src", `https://www.youtube-nocookie.com/embed/${VIDEO_ID}?rel=0&start=30`);
    expect(within(r).getByText(/Intro/)).toBeInTheDocument();
    expect(fileAsked()).toBe(0);
  });

  test("a time in the transcript starts the video there", async () => {
    openReader(talk);
    const r = await reader();
    await within(r).findByTitle("Week 3");
    await userEvent.click(within(r).getByRole("button", { name: "Play from 1:02:03" }));
    expect(within(r).getByTitle("Week 3")).toHaveAttribute("src", `https://www.youtube-nocookie.com/embed/${VIDEO_ID}?rel=0&start=3723&autoplay=1`);
    await userEvent.click(within(r).getByRole("button", { name: "Play from 1:23" }));
    expect(within(r).getByTitle("Week 3").getAttribute("src")).toContain("start=83&autoplay=1");
  });

  test("a cite of a moment starts the video at that moment", async () => {
    openReader(talk, { spot: { charStart: 0, charEnd: 0, startMs: 83_000 } });
    const r = await reader();
    expect(await within(r).findByTitle("Week 3")).toHaveAttribute("src", `https://www.youtube-nocookie.com/embed/${VIDEO_ID}?rel=0&start=83`);
  });

  test("a YouTube source read by its title only, with no link kept, is its text alone", async () => {
    openReader(detail({ kind: "youtube" }, "A talk"));
    const r = await reader();
    expect(await within(r).findByText("A talk")).toBeInTheDocument();
    expect(within(r).queryByTitle("Week 3")).not.toBeInTheDocument();
  });
});

describe("a table", () => {
  const csv = detail({ kind: "text", uploadId: "u1" }, "Table with 2 row(s) and 3 column(s): name, topic, score\n\nname,topic,score\nAda,Limits,91\nBo,\"Chain rule, again\",78");

  test("a CSV file opens as a table, its first row as the head, with a switch to its text", async () => {
    openReader(csv, { fileType: "text/csv" });
    const r = await reader();
    const grid = await within(r).findByRole("table");
    expect(within(grid).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["name", "topic", "score"]);
    expect(within(grid).getAllByRole("row")).toHaveLength(3);
    expect(within(grid).getByText("Chain rule, again")).toBeInTheDocument();
    expect(within(grid).getByText("91")).toHaveClass("num");
    expect(within(r).getByText("2 rows · 3 columns")).toBeInTheDocument();
    expect(within(r).getByRole("button", { name: "Table" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(within(r).getByRole("button", { name: "Text" }));
    expect(within(r).queryByRole("table")).not.toBeInTheDocument();
    expect(within(r).getByText(/Table with 2 row/)).toBeInTheDocument();
  });

  test("opened at cited words, a table source shows its text with them marked", async () => {
    openReader(csv, { fileType: "text/csv", spot: { charStart: 0, charEnd: 200, quote: "Ada,Limits" } });
    const r = await reader();
    expect(await within(r).findByRole("button", { name: "Text" })).toHaveAttribute("aria-pressed", "true");
    expect(within(r).getByText("Ada,Limits")).toHaveClass("spot");
    expect(within(r).queryByRole("table")).not.toBeInTheDocument();
  });

  test("a workbook has one tab per sheet", async () => {
    const { fileAsked } = openReader(detail({ kind: "spreadsheet", uploadId: "u1" }, "Sheet: Budget\nItem\tCost\nBooks\t40\n\nSheet: Plan\nWeek\tTopic\n1\tLimits\n2\tDerivatives"));
    const r = await reader();
    const tabs = await within(r).findByRole("tablist", { name: "Sheets" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Budget", "Plan"]);
    expect(within(r).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Item", "Cost"]);
    await userEvent.click(within(tabs).getByRole("tab", { name: "Plan" }));
    expect(within(tabs).getByRole("tab", { name: "Plan" })).toHaveAttribute("aria-selected", "true");
    expect(within(r).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Week", "Topic"]);
    expect(within(r).getByText("2 rows · 2 columns")).toBeInTheDocument();
    // The engine names a spreadsheet, so its file is never asked what it is.
    expect(fileAsked()).toBe(0);
  });

  test("a spreadsheet whose text has no table in it is its text alone", async () => {
    const { fileAsked } = openReader(detail({ kind: "spreadsheet", uploadId: "u1" }, "Nothing tabular here."), { fileType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const r = await reader();
    expect(await within(r).findByText("Nothing tabular here.")).toBeInTheDocument();
    await vi.waitFor(() => expect(fileAsked()).toBe(1));
    expect(within(r).queryByRole("group", { name: "Show" })).not.toBeInTheDocument();
  });
});

test("an uploaded note is its text alone: its file is asked what it is once, and nothing else is drawn", async () => {
  const { fileAsked } = openReader(detail({ kind: "text", uploadId: "u1" }, "Plain notes on limits."), { fileType: "text/plain" });
  const r = await reader();
  expect(await within(r).findByText("Plain notes on limits.")).toBeInTheDocument();
  await vi.waitFor(() => expect(fileAsked()).toBe(1));
  expect(within(r).queryByRole("group", { name: "Show" })).not.toBeInTheDocument();
  expect(within(r).queryByRole("img")).not.toBeInTheDocument();
});

describe("the registry", () => {
  const ctx = (over: Partial<ViewerContext>): ViewerContext => ({ ...(detail({}, "") as unknown as ViewerContext), text: "", ...over });

  test("picks one viewer per source, by what the engine and the file say", () => {
    const id = (c: ViewerContext) => viewerFor(c)?.id;
    const file = { fileUrl: "/api/v1/sources/s1/file" };
    expect(id(ctx({ ...file, source: { ...ctx({}).source, kind: "pdf" } }))).toBe("pdf");
    expect(id(ctx({ ...file, fileType: "application/pdf" }))).toBe("pdf");
    expect(id(ctx({ source: { ...ctx({}).source, kind: "pdf" } }))).toBeUndefined();
    expect(id(ctx({ ...file, fileType: "image/webp" }))).toBe("image");
    expect(id(ctx({ ...file, fileType: "audio/ogg" }))).toBe("media");
    expect(id(ctx({ ...file, fileType: "video/webm" }))).toBe("media");
    expect(id(ctx({ fileType: "video/webm" }))).toBeUndefined();
    expect(id(ctx({ ...file, fileType: "text/tab-separated-values", text: "a\tb\n1\t2" }))).toBe("table");
    expect(id(ctx({ source: { ...ctx({}).source, filePath: "/notes/marks.csv" }, text: "a,b\n1,2" }))).toBe("table");
    expect(id(ctx({ source: { ...ctx({}).source, url: `https://youtu.be/${VIDEO_ID}` } }))).toBe("youtube");
    expect(id(ctx({ ...file, fileType: "text/plain", text: "a,b" }))).toBeUndefined();
  });

  test("every viewer has its own id, and one in the text's place names its side of the switch", () => {
    const ids = SOURCE_VIEWERS.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const v of SOURCE_VIEWERS) if (v.mode === "tabs") expect(v.label).toBeTruthy();
  });

  test("the first viewer that matches wins", () => {
    const first: SourceViewer = { id: "first", mode: "above-text", matches: () => true, View: () => null };
    const second: SourceViewer = { id: "second", mode: "above-text", matches: () => true, View: () => null };
    expect(viewerFor(ctx({}), [first, second])?.id).toBe("first");
    expect(viewerFor(ctx({}), [])).toBeUndefined();
  });
});
