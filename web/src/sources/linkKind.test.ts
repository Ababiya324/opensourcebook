import { expect, test } from "vitest";
import { linkKind } from "./linkKind";

test("names what a typed link is, the way the engine's readers take it", () => {
  const cases: Array<[string, string | undefined]> = [
    ["2401.12345", "arXiv paper"],
    ["arXiv:1706.03762", "arXiv paper"],
    ["https://arxiv.org/abs/1706.03762v2", "arXiv paper"],
    ["10.1038/nature12373", "DOI"],
    ["doi:10.1038/nature12373", "DOI"],
    ["https://doi.org/10.1038/nature12373", "DOI"],
    ["zotero://select/library/items/ABCD2345", "Zotero"],
    ["http://localhost:23119/api/users/0/items/ABCD2345", "Zotero"],
    ["https://github.com/owner/repo", "GitHub repo"],
    ["github.com/owner/repo/tree/main/docs", "GitHub repo"],
    ["https://github.com/owner/repo/blob/main/a.py", "GitHub file"],
    ["https://www.dropbox.com/scl/fi/abc/notes.pdf?dl=0", "Dropbox file"],
    ["https://podcasts.apple.com/us/podcast/show/id123", "Podcast"],
    ["https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk", "Podcast"],
    ["https://example.com/feed.xml", "Podcast or RSS feed"],
    ["https://example.com/blog/rss", "Podcast or RSS feed"],
    ["https://youtu.be/abc", "YouTube"],
    ["https://docs.google.com/document/d/abc", "Google Drive"],
    ["example.com/notes", "Web page"],
    ["https://github.com/", "Web page"],
    ["", undefined],
    ["exam", undefined],
    ["two words", undefined],
    ["ftp://example.com/a", undefined],
  ];
  for (const [value, kind] of cases) expect(linkKind(value), value).toBe(kind);
});
