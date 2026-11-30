/**
 * A long quote read aloud over a picture that holds still. When the voice reads a passage word for word (the words of
 * a cite, or words the narration puts in quotation marks) for several seconds and nothing on screen changes, the
 * viewer hears the quote and stops looking. This finds those stretches in a built scene, from its own frames.
 */
import type { Scene } from "../engine/core/types.ts";
import { inventory } from "../pipeline/lib/look.ts";

export const QUOTE = {
  /** A read passage this many words long or longer is a long quote. Our setting: about four seconds of speech. */
  words: 10,
  /** The picture holding still this long inside a long quote is reported. Our setting, under the viewer report's three seconds, since a quote read over a still frame is heard rather than watched. */
  stillSeconds: 2.5,
  /** How often the picture is compared while the quote is read, in seconds. */
  step: 0.25,
};

export type Spoken = { text: string; start: number; end: number };
/** A long quote as the voice reads it: its first and last word (from 0) and where it comes from. */
export type Quoted = { from: number; to: number; source: string };

const plain = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const opens = (w: string) => /^[("'‘“[]*["“]/.test(w);
const closes = (w: string) => /["”][)\]'’.,;:!?]*$/.test(w);

/** The stretches of the spoken words that read a passage: words in quotation marks, and runs of a cite's own words. */
export function quotedStretches(words: Spoken[], cites: { passageId?: string; quote: string }[]): Quoted[] {
  const found: Quoted[] = [];
  // In quotation marks: from the word that opens them to the word that closes them.
  for (let i = 0; i < words.length; i++) {
    if (!opens(words[i]!.text)) continue;
    let j = i;
    while (j < words.length - 1 && !(closes(words[j]!.text) && (j > i || words[j]!.text.length > 1))) j++;
    if (closes(words[j]!.text) && j - i + 1 >= QUOTE.words) found.push({ from: i, to: j, source: "in quotation marks" });
    i = j;
  }
  // A cite read word for word: the longest runs of spoken words that follow the quote's own words in order.
  const said = words.map((w) => plain(w.text));
  for (const cite of cites) {
    const q = cite.quote.split(/\s+/).map(plain).filter(Boolean);
    let prev = new Array<number>(q.length + 1).fill(0);
    for (let i = 1; i <= said.length; i++) {
      const row = new Array<number>(q.length + 1).fill(0);
      for (let k = 1; k <= q.length; k++) if (said[i - 1] && said[i - 1] === q[k - 1]) row[k] = prev[k - 1]! + 1;
      // A run ends where the next spoken word does not go on with it.
      for (let k = 1; k <= q.length; k++) {
        const n = row[k]!;
        const goesOn = i < said.length && k < q.length && said[i] === q[k];
        if (n >= QUOTE.words && !goesOn) found.push({ from: i - n, to: i - 1, source: cite.passageId ? `the cite of ${cite.passageId}` : "a cite" });
      }
      prev = row;
    }
  }
  // Overlapping finds are one stretch.
  const merged: Quoted[] = [];
  for (const s of found.sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else merged.push({ ...s });
  }
  return merged;
}

// What the viewer sees at a frame: each thing's place, size, look and words.
const look = (scene: Scene, f: number) =>
  inventory(scene, f)
    .filter((t) => t.opacity > 0.1)
    .map((t) => `${t.id}:${[t.box.x0, t.box.y0, t.box.x1, t.box.y1].map((v) => Math.round(v / 6)).join(",")}:${Math.round(t.opacity * 5)}:${t.color ?? ""}:${t.muted ? 1 : 0}:${t.text ?? ""}`)
    .sort()
    .join("|");

/** Warnings for each long quote the voice reads while the picture holds still, with what to do instead. */
export function quoteHolds(scene: Scene, words: Spoken[], cites: { passageId?: string; quote: string }[]): string[] {
  const out: string[] = [];
  const last = scene.frames - 1;
  for (const q of quotedStretches(words, cites)) {
    const [a, b] = [words[q.from]!.start, Math.min(words[q.to]!.end, last / scene.fps)];
    let longest = { from: a, to: a };
    let from = a;
    let before = look(scene, Math.min(last, Math.round(a * scene.fps)));
    for (let t = a + QUOTE.step; t <= b + 1e-9; t += QUOTE.step) {
      const now = look(scene, Math.min(last, Math.round(t * scene.fps)));
      if (now !== before) from = t;
      if (t - from > longest.to - longest.from) longest = { from, to: t };
      before = now;
    }
    const still = longest.to - longest.from;
    if (still < QUOTE.stillSeconds) continue;
    const said = words.slice(q.from, q.to + 1).map((w) => w.text).join(" ").replace(/^[("'\u2018\u201c]+|["\u201d)'\u2019]+[.,;:!?]*$/g, "");
    out.push(
      `A long quote over a still picture: from ${longest.from.toFixed(1)} to ${longest.to.toFixed(1)} s nothing on screen changes while the voice reads ${q.to - q.from + 1} words (@${q.from} to @${q.to}, ${q.source}): "${said.length > 90 ? `${said.slice(0, 90)}…` : said}". A quote read over a frame that holds is heard, not watched. Build it up as it is read (a line or a phrase arriving on the word that starts it), mark the words as they are said (a highlight swept under each line in a keep state at its first word), or cut to what it names; keep it few enough words a line that it reads on a phone.`,
    );
  }
  return out;
}
