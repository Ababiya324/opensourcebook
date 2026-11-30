import { findQuote, foldText, pageText, piecesOf } from "./pdfQuote";

const page = pageText([
  { str: "In the simplest relay each protein in turn acti-", hasEOL: true },
  { str: "vates the next, usually by adding or removing a", hasEOL: true },
  { str: "phosphate group. The three largest families, G-protein-", hasEOL: true },
  { str: "coupled receptors and the ﬁrst others, differ." },
]);
const found = (quote: string) => {
  const at = findQuote(page.text, quote);
  return at && page.text.slice(at[0], at[1]);
};

test("a page's pieces join into its text, a line break after each that ends a line", () => {
  expect(pageText([{ str: "ab", hasEOL: true }, { str: "c" }, { str: "d" }])).toEqual({ text: "ab\ncd", spans: [[0, 2], [3, 4], [4, 5]] });
});

test("finds a quote across line breaks and a word broken by a hyphen at a line's end, ignoring case", () => {
  expect(found("each protein in turn activates the next")).toBe("each protein in turn acti-\nvates the next");
  expect(found("USUALLY BY ADDING   or removing")).toBe("usually by adding or removing");
});

test("curly quotes, dashes and ligatures read as their plain letters", () => {
  const curly = pageText([{ str: "the cell’s “answer” — its response" }]);
  expect(findQuote(curly.text, `the cell's "answer" - its response`)).toEqual([0, curly.text.length]);
  expect(found("the first others")).toBe("the ﬁrst others");
});

test("a quote that kept the hyphen of a word split at a line's end is still found", () => {
  expect(found("G-protein-coupled receptors")).toBe("G-protein-\ncoupled receptors");
});

test("words that are not on the page, and an empty quote, are not found", () => {
  expect(findQuote(page.text, "a scanned page has no words")).toBeUndefined();
  expect(findQuote(page.text, "   ")).toBeUndefined();
  expect(findQuote("", "relay")).toBeUndefined();
});

test("folding keeps where each character came from", () => {
  const folded = foldText("  A  b\nC ");
  expect(folded.text).toBe("a b c");
  expect(folded.from).toEqual([2, 3, 5, 6, 7]);
});

test("a span of the page's text is split into the parts of each piece it covers", () => {
  const at = findQuote(page.text, "acti- vates the")!;
  expect(piecesOf(page.spans, at)).toEqual([[0, 43, 48], [1, 0, 9]]);
});
