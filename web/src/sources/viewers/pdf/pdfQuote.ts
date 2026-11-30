/**
 * Finding a cite's quoted words on a PDF's page, in the text its text layer
 * draws. The page's text and the quote are compared as a person reads them:
 * runs of space and line breaks are one space, a word broken at a line's
 * end by a hyphen is one word, case, ligatures, curly quotes and dashes do
 * not count. When that still finds nothing (a quote that kept the hyphen of
 * a word split at a line end), only letters and digits are compared.
 * Nothing found (a scanned page has no text) is undefined.
 */

/** One piece of a page's text, as the PDF gives it: its words, and whether a line ends after it. */
export interface PageItem {
  str: string;
  hasEOL?: boolean;
}

/** A page's pieces joined into its text, with where each piece sits in it. */
export function pageText(items: readonly PageItem[]): { text: string; spans: Array<[number, number]> } {
  let text = "";
  const spans: Array<[number, number]> = [];
  for (const item of items) {
    const start = text.length;
    text += item.str;
    spans.push([start, text.length]);
    if (item.hasEOL) text += "\n";
  }
  return { text, spans };
}

const SOFT_HYPHEN = "­";
const HYPHENS = new Set(["-", "‐", "‑"]);
const FOLD: Record<string, string> = {
  "‘": "'", "’": "'", "‚": "'", "‛": "'", "′": "'",
  "“": '"', "”": '"', "„": '"', "″": '"',
  "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "−": "-",
};
const LETTER = /[\p{L}\p{N}]/u;

/** Text as compared, and for each of its characters the place in the original it came from. */
interface Folded {
  text: string;
  from: number[];
}

/** Text folded for comparing as a person reads it (see the top of this file). */
export function foldText(source: string): Folded {
  let text = "";
  const from: number[] = [];
  const add = (chars: string, at: number) => {
    for (const c of chars) {
      text += c;
      from.push(at);
    }
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    if (ch === SOFT_HYPHEN) continue;
    if (/\s/.test(ch)) {
      if (text && !text.endsWith(" ")) add(" ", i);
      continue;
    }
    if (HYPHENS.has(ch) && LETTER.test(source[i - 1] ?? "")) {
      // A word broken at a line's end: the hyphen, then space holding a line break, then the rest of the word.
      const gap = /^[^\S\n]*\n\s*/.exec(source.slice(i + 1));
      if (gap && LETTER.test(source[i + 1 + gap[0].length] ?? "")) {
        i += gap[0].length;
        continue;
      }
    }
    add((FOLD[ch] ?? ch).normalize("NFKC").toLowerCase(), i);
  }
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    from.pop();
  }
  return { text, from };
}

/** Only the letters and digits of folded text, keeping where each came from. */
function lettersOnly(folded: Folded): Folded {
  let text = "";
  const from: number[] = [];
  [...folded.text].forEach((c, i) => {
    if (!LETTER.test(c)) return;
    text += c;
    from.push(folded.from[i]!);
  });
  return { text, from };
}

/** Where in `text` the quote is, as `[start, end)` of the original text; undefined when it is not there. */
export function findQuote(text: string, quote: string): [number, number] | undefined {
  const page = foldText(text);
  const words = foldText(quote).text.trim();
  if (!words) return undefined;
  const hit = (hay: Folded, needle: string): [number, number] | undefined => {
    if (!needle) return undefined;
    const at = hay.text.indexOf(needle);
    if (at < 0) return undefined;
    return [hay.from[at]!, hay.from[at + needle.length - 1]! + 1];
  };
  return hit(page, words) ?? hit(lettersOnly(page), lettersOnly(foldText(quote)).text);
}

/** The parts of each piece of a page that a span of its text covers, as `[piece, from, to)` within the piece. */
export function piecesOf(spans: ReadonlyArray<[number, number]>, [start, end]: [number, number]): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  spans.forEach(([s, e], i) => {
    const from = Math.max(s, start);
    const to = Math.min(e, end);
    if (to > from) out.push([i, from - s, to - s]);
  });
  return out;
}
