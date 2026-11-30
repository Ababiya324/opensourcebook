import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Source } from "../../api/types";
import { SourceReader } from "../../project/SourceReader";
import type { Spot } from "../../project/spot";
import { now } from "../../test/fakeEngine";
import { renderWithEngine } from "../../test/renderWithEngine";

function detail(source: Partial<Source>, text: string) {
  return {
    source: { id: "s1", projectId: "p1", kind: "text", title: "Week 3", createdAt: now, updatedAt: now, ...source },
    extraction: { contentHash: "h", kind: source.kind ?? "text", status: "ready", text, createdAt: now, updatedAt: now },
    chunkCount: 1,
  };
}

function openReader(d: ReturnType<typeof detail>, { spot, fileType, sources, onOpenSource }: { spot?: Spot; fileType?: string; sources?: Array<{ id: string; title: string }>; onOpenSource?: (id: string) => void } = {}) {
  return renderWithEngine(<SourceReader sourceId="s1" views={[]} {...(spot ? { spot } : {})} {...(sources ? { sources } : {})} {...(onOpenSource ? { onOpenSource } : {})} />, {
    "GET /v1/sources/:id": d,
    ...(fileType ? { "GET /v1/sources/:id/file": () => new Response("bytes", { headers: { "content-type": fileType } }) } : {}),
  });
}

const reader = () => screen.findByRole("region", { name: "Source" });

describe("a conversation", () => {
  const chat = detail({ title: "Study chat" }, "### User\nWhat is a limit?\n### Assistant\nWhere a function heads.");

  test("opens as a conversation, one turn each, and switches to its text", async () => {
    openReader(chat);
    const r = await reader();
    const turns = await within(r).findByRole("list", { name: "Conversation" });
    expect(within(turns).getAllByRole("listitem")).toHaveLength(2);
    expect(within(r).getByRole("button", { name: "Conversation" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(r).getByRole("button", { name: "Text" }));
    expect(within(r).queryByRole("list", { name: "Conversation" })).not.toBeInTheDocument();
    expect(within(r).getByText(/What is a limit\?/)).toBeInTheDocument();
  });

  test("a cite of its words opens the text with them marked", async () => {
    openReader(chat, { spot: { charStart: 0, charEnd: chat.extraction.text.length, quote: "a function heads", n: 1 } });
    const r = await reader();
    // A chat is Markdown: its cited block is marked, the quoted words in it exactly.
    expect(await within(r).findByText("a function heads")).toHaveClass("exact");
    expect(within(r).getByRole("button", { name: "Text" })).toHaveAttribute("aria-pressed", "true");
  });

  test("an uploaded chat export is a conversation once its file says it is text; a recording keeps its player", async () => {
    const stamped = "[00:01] Mira: Hello\n[00:05] Lee: Hi there";
    openReader(detail({ title: "Call", uploadId: "u1" }, stamped), { fileType: "text/plain" });
    expect(await within(await reader()).findByRole("list", { name: "Conversation" })).toBeInTheDocument();
  });

  test("a recording whose transcript reads like turns is still a player above its text", async () => {
    const { container } = openReader(detail({ title: "Call", kind: "audio", uploadId: "u1" }, "[00:01] Mira: Hello\n[00:05] Lee: Hi there"), { fileType: "audio/mpeg" });
    const r = await reader();
    await vi.waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    expect(within(r).queryByRole("list", { name: "Conversation" })).not.toBeInTheDocument();
  });
});

describe("an email", () => {
  const text = "From: Mira <mira@example.org>\nTo: Lee <lee@example.org>\nSubject: Week 3 notes\nDate: Mon, 30 Nov 2026 09:00:00 +0000\n\nA limit describes where a function heads.";

  test("shows its headers in a card above its body", async () => {
    openReader(detail({ title: "Week 3 notes", kind: "email" }, text));
    const r = await reader();
    const details = await within(r).findByLabelText("Email details");
    expect(within(details).getByText("Subject")).toBeInTheDocument();
    expect(within(details).getByText("Week 3 notes")).toBeInTheDocument();
    expect(within(r).getByText(/A limit describes/)).toBeInTheDocument();
    expect(within(r).queryByText(/^From: Mira/)).not.toBeInTheDocument();
  });

  test("a cite in its body is marked in the body under the card", async () => {
    const at = text.indexOf("where a function");
    openReader(detail({ title: "Week 3 notes", kind: "email" }, text), { spot: { charStart: at, charEnd: at + "where a function".length, n: 2 } });
    const r = await reader();
    expect(await within(r).findByText("where a function")).toHaveClass("spot");
    expect(within(r).getByLabelText("Email details")).toBeInTheDocument();
  });

  test("a cite in its headers marks the whole text as it was read", async () => {
    const at = text.indexOf("Week 3 notes");
    openReader(detail({ title: "Week 3 notes", kind: "email" }, text), { spot: { charStart: at, charEnd: at + "Week 3 notes".length } });
    const r = await reader();
    expect(await within(r).findByText("Week 3 notes", { selector: ".spot" })).toBeInTheDocument();
    expect(within(r).queryByLabelText("Email details")).not.toBeInTheDocument();
  });
});

describe("maths and links between notes", () => {
  const note = detail({ title: "Limits" }, "The limit $\\lim_{x \\to 0} x^2 = 0$ is in [[Week 4]] and [[Missing note]].");

  test("draws maths and opens the project's source a [[link]] names", async () => {
    const opened: string[] = [];
    const { container } = openReader(note, { sources: [{ id: "s1", title: "Limits" }, { id: "s4", title: "Week 4" }], onOpenSource: (id) => opened.push(id) });
    const r = await reader();
    await userEvent.click(await within(r).findByRole("button", { name: "Week 4" }));
    expect(opened).toEqual(["s4"]);
    await vi.waitFor(() => expect(container.querySelector(".katex")).not.toBeNull());
    expect(within(r).queryByRole("button", { name: "Missing note" })).not.toBeInTheDocument();
    expect(within(r).getByText("Missing note")).toHaveAttribute("title", "Source not found");
  });

  test("a cited spot is marked on the plain text instead", async () => {
    const { container } = openReader(note, { spot: { charStart: 0, charEnd: 9, n: 1 } });
    const r = await reader();
    expect(await within(r).findByText("The limit")).toHaveClass("spot");
    expect(container.querySelector(".katex")).toBeNull();
  });
});

describe("the files kept for a source", () => {
  const withKept = (source: Partial<Source>, extraction: Record<string, unknown>) => {
    const d = detail(source, "A limit describes where a function heads.");
    return { ...d, extraction: { ...d.extraction, ...extraction } };
  };
  const bar = async () => within(await reader()).findByRole("region", { name: "Saved files" });

  test("a web page lists its page and its text as Markdown, each through the app, with its link", async () => {
    openReader(withKept({ kind: "web", url: "https://example.org/limits" }, {
      files: [
        { name: "Week 3.html", url: "/v1/assets/f1", contentType: "text/html; charset=utf-8", byteLength: 2048, role: "page" },
        { name: "Week 3.md", url: "/v1/assets/f2", contentType: "text/markdown; charset=utf-8", byteLength: 512, role: "text" },
      ],
    }));
    const files = await bar();
    expect(within(files).getByRole("link", { name: "Open the original" })).toHaveAttribute("href", "https://example.org/limits");
    expect(within(files).getByRole("link", { name: "Open Week 3.html" })).toHaveAttribute("href", "/api/v1/assets/f1");
    expect(within(files).getByRole("link", { name: "Download Week 3.md" })).toHaveAttribute("href", "/api/v1/assets/f2");
    expect(within(files).getByText("2.0 KB")).toBeInTheDocument();
  });

  test("a shared file lists the file itself beside its text", async () => {
    openReader(withKept({ kind: "pdf", url: "https://drive.google.com/file/d/x/view" }, {
      files: [
        { name: "Week 3.pdf", url: "/v1/assets/f3", contentType: "application/pdf", byteLength: 1024 * 1024, role: "original" },
        { name: "Week 3.md", url: "/v1/assets/f4", contentType: "text/markdown; charset=utf-8", byteLength: 100, role: "text" },
      ],
    }));
    const files = await bar();
    expect(within(files).getByRole("link", { name: "Download Week 3.pdf" })).toHaveAttribute("download", "Week 3.pdf");
    expect(within(files).getByText("1.0 MB")).toBeInTheDocument();
  });

  test("a podcast episode's kept audio plays in the bar; audio the engine did not keep is named, not loaded", async () => {
    const { container } = openReader(withKept({ kind: "podcast", title: "Episode 12", url: "https://example.org/feed.xml" }, {
      assets: [
        { id: "a1", kind: "audio", url: "/v1/assets/a1", contentType: "audio/mpeg" },
        { id: "a2", kind: "audio", url: "https://cdn.example.org/ep12.mp3", caption: "Elsewhere" },
        { id: "i1", kind: "image", url: "/v1/assets/i1", contentType: "image/png" },
      ],
    }));
    const files = await bar();
    expect(within(files).getByText("Episode 12, audio")).toBeInTheDocument();
    expect(container.querySelector("audio")).toHaveAttribute("src", "/api/v1/assets/a1");
    expect(container.querySelectorAll("audio")).toHaveLength(1);
    expect(within(files).getByText("Elsewhere")).toBeInTheDocument();
    expect(within(files).queryByRole("link", { name: "Open Elsewhere" })).not.toBeInTheDocument();
    expect(within(files).queryByText(/i1|png/)).not.toBeInTheDocument();
  });

  test("an engine that keeps no files lists none, and the bar keeps only the original", async () => {
    openReader(detail({ kind: "web", url: "https://example.org/limits" }, "A limit describes where a function heads."));
    const r = await reader();
    expect(await within(r).findByText(/A limit describes/)).toBeInTheDocument();
    const files = within(r).getByRole("region", { name: "Saved files" });
    expect(within(files).queryByText("Kept")).not.toBeInTheDocument();
    expect(within(files).getAllByRole("link")).toHaveLength(1);
  });

  test("pasted text, with no file and no link, shows no bar", async () => {
    openReader(detail({ kind: "text" }, "A limit describes where a function heads."));
    const r = await reader();
    expect(await within(r).findByText(/A limit describes/)).toBeInTheDocument();
    expect(within(r).queryByRole("region", { name: "Saved files" })).not.toBeInTheDocument();
  });
});

describe("the reader's header", () => {
  test("names the kind with its icon, how long it is and that it was read, and opens on a page of its own at the same spot", async () => {
    const d = detail({ kind: "pdf", detail: { count: 38, unit: "pages" }, url: "https://example.org/ch8.pdf" }, "Signals rarely act on a cell directly.");
    openReader(d, { spot: { charStart: 0, charEnd: 7, quote: "Signals", n: 3, page: 12 } });
    const r = await reader();
    expect(await within(r).findByText("PDF · 38 pages · read")).toBeInTheDocument();
    const expand = within(r).getByRole("link", { name: "Open on its own page" });
    const to = new URL(expand.getAttribute("href")!, "https://app.invalid");
    expect(to.pathname).toBe("/sources/s1");
    expect(Object.fromEntries(to.searchParams)).toEqual({ at: "0-7", quote: "Signals", n: "3", page: "12", full: "1" });
  });

  test("an email says who it is from", async () => {
    openReader(detail({ title: "Lab 6 moved", kind: "text" }, "From: Dr. Rachel Hall <rhall@example.edu>\nSubject: Lab 6\n\nHi all."));
    const r = await reader();
    expect(await within(r).findByText("Email · from Dr. Rachel Hall · read")).toBeInTheDocument();
  });
});

describe("a note", () => {
  const md = "---\ncourse: Biology 101\nweek: 6\n---\n# Rates\n\nThe amount falls, see [[Decay]]:\n\n$$c(t) = c_0 e^{-kt}$$\n\n```python\ndef rate(k, c):\n    return -k * c\n```\n";

  test("opens as a note: its properties as pills, a link as a chip, maths centred and code in colour; Text shows it as written", async () => {
    const opened: string[] = [];
    const { container } = openReader(detail({ title: "Rates.md" }, md), { sources: [{ id: "s2", title: "Decay" }], onOpenSource: (id) => opened.push(id) });
    const r = await reader();
    expect(await within(r).findByRole("button", { name: "Note" })).toHaveAttribute("aria-pressed", "true");
    const props = within(r).getByRole("list", { name: "Properties" });
    expect(within(props).getAllByRole("listitem").map((p) => p.textContent)).toEqual(["course: Biology 101", "week: 6"]);
    expect(within(r).getByRole("heading", { name: "Rates" })).toBeInTheDocument();
    await userEvent.click(within(r).getByRole("button", { name: "Decay" }));
    expect(opened).toEqual(["s2"]);
    expect(container.querySelector(".rsv-formula-display")).not.toBeNull();
    expect(container.querySelector(".rsv-code .tok-keyword")).toHaveTextContent("def");

    await userEvent.click(within(r).getByRole("button", { name: "Text" }));
    expect(within(r).queryByRole("list", { name: "Properties" })).not.toBeInTheDocument();
    expect(within(r).getByText(/\[\[Decay\]\]/)).toBeInTheDocument();
  });
});

describe("a table", () => {
  test("lines a number column's head up with its numbers, and the arrow keys move between sheets", async () => {
    openReader(detail({ kind: "spreadsheet", uploadId: "u1" }, "Sheet: Results\nGene\tControl\tChange\nFOS\t1.00\t+141%\nMYC\t1.00\t−38%\n\nSheet: Notes\nWhat\tWhy\na\tb"));
    const r = await reader();
    const heads = await within(r).findAllByRole("columnheader");
    expect(heads.map((h) => h.className)).toEqual(["", "num", "num"]);
    expect(within(r).getByText("−38%")).toHaveClass("num");
    const results = within(r).getByRole("tab", { name: "Results" });
    results.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(within(r).getByRole("tab", { name: "Notes" })).toHaveAttribute("aria-selected", "true");
    expect(within(r).getByRole("tab", { name: "Notes" })).toHaveFocus();
  });
});
