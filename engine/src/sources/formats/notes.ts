import { file, list, record, safeName, str, timestamp, type ExportFormat } from "./types";
import { cleanNoteMarkdown } from "./markdown";

export const keep: ExportFormat = {
  id: "keep", read({ json }) {
    const note = record(json);
    if (!("textContent" in note || "listContent" in note) || !("title" in note)) return undefined;
    const title = str(note.title) || "Untitled";
    const metadata = [
      ["Created", timestamp(note.createdTimestampUsec, true)], ["Updated", timestamp(note.userEditedTimestampUsec, true)],
      ["Labels", list(note.labels).map(l => str(record(l).name)).filter(Boolean).join(", ")],
    ].filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`);
    const checks = list(note.listContent).map(l => { const item = record(l); return `- [${item.isChecked ? "x" : " "}] ${str(item.text)}`; });
    const links = list(note.annotations).map(a => record(a)).flatMap(a => {
      const url = str(a.url); return url ? [`${str(a.title) || "Link"}: ${url}${str(a.description) ? "\n" + str(a.description) : ""}`] : [];
    });
    return [file(safeName(title) + ".md", [`# ${title}`, metadata.join("\n"), str(note.textContent), checks.join("\n"), links.join("\n\n")].filter(Boolean).join("\n\n"))];
  },
};
export const clippings: ExportFormat = {
  id: "clippings", read({ text }) {
    if (!/^={10}\s*$/m.test(text)) return undefined;
    const books = new Map<string, string[]>();
    for (const block of text.replace(/\r\n?/g, "\n").split(/^={10}\s*$/m)) {
      const lines = block.trim().split("\n");
      if (lines.length < 3 || !/^[-–]\s/.test(lines[1] ?? "")) continue;
      const title = lines[0].replace(/^\uFEFF/, "");
      const entries = books.get(title) ?? [];
      entries.push(`${lines[1].replace(/^[-–]\s*/, "")}\n\n${lines.slice(2).join("\n").trim()}`);
      books.set(title, entries);
    }
    if (!books.size) return undefined;
    return [...books].map(([title, entries]) => file(safeName(title) + ".md", `# ${title}\n\n${entries.join("\n\n---\n\n")}`));
  },
};
/** A Markdown export keeps its front matter and block nesting. */
export const markdown: ExportFormat = {
  id: "markdown", read({ name, text }) {
    if (!/\.(md|markdown)$/i.test(name)) return undefined;
    return [file(name, cleanNoteMarkdown(text))];
  },
};

/** Readwise's CSV export uses quoted cells, including highlights spanning several lines. */
export const readwise: ExportFormat = {
  id: "readwise", read({ name, text }) {
    if (!/\.csv$/i.test(name)) return undefined;
    const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
      else if (c === "," && !quoted) { row.push(cell); cell = ""; }
      else if (c === "\n" && !quoted) { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const header = (rows.shift() ?? []).map(c => c.trim().toLowerCase());
    const highlight = header.indexOf("highlight"), title = header.indexOf("book title"), author = header.indexOf("book author");
    if (highlight < 0 || title < 0) return undefined;
    const groups = new Map<string, string[]>();
    for (const r of rows) {
      if (!r[highlight]) continue;
      const book = `${r[title] || "Untitled"}${r[author] ? " (" + r[author] + ")" : ""}`;
      const extra = header.flatMap((key, i) => i !== highlight && i !== title && i !== author && r[i] ? [`${key}: ${r[i]}`] : []);
      const entries = groups.get(book) ?? []; entries.push([r[highlight], ...extra].join("\n\n")); groups.set(book, entries);
    }
    return [...groups].map(([book, entries]) => file(safeName(book) + ".md", `# ${book}\n\n${entries.join("\n\n---\n\n")}`));
  },
};
