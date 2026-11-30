/** The one line under a drop area: what sources can be. */
export const CAN_ADD_LINE = "PDFs, docs, books, code, notes, chats, audio & video";

/** Everything a source can be, in four groups. Kept to what the engine reads (CHANGES.md, docs/ROADMAP.md). */
export const CAN_ADD: ReadonlyArray<{ title: string; items: string }> = [
  { title: "Documents & books", items: "PDF, scans, Word, PowerPoint, Excel, EPUB, LaTeX, ODF, RTF, email, zip" },
  { title: "Notes & chats", items: "Notion, Obsidian, Kindle, Keep, Bear, Logseq, ChatGPT, Claude, WhatsApp, Telegram" },
  { title: "Papers & code", items: "arXiv, DOI, BibTeX, Zotero, GitHub repos, code files, Jupyter notebooks" },
  { title: "Web & media", items: "Web pages, Google Docs, Dropbox, YouTube, podcasts, RSS, recordings, subtitles" },
];
