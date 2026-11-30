/** A time written in a transcript, and where it is in the text. */
export interface TimeMark {
  start: number;
  end: number;
  seconds: number;
}

/**
 * `[01:23]`, `(1:02:03)` anywhere, or `01:23` opening a line: the ways a
 * transcript marks when something is said. A bare time inside a sentence
 * ("at 10:30") is left as words.
 */
const MARK = /[[(](\d{1,2}(?::\d{2}){1,2})(?:[.,]\d+)?[\])]|^[ \t]*(\d{1,2}(?::\d{2}){1,2})(?=[\s\-–—|,.:)\]]|$)/gm;

/** Seconds from `m:ss` or `h:mm:ss`; undefined when a part after the first is 60 or more. */
export function parseTime(text: string): number | undefined {
  const parts = text.split(":").map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !Number.isInteger(p) || p < 0) || parts.slice(1).some((p) => p >= 60)) return undefined;
  return parts.reduce((total, p) => total * 60 + p, 0);
}

/** `1:23` or `1:02:03`, as a person reads a time. */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Every time marked in a text, in order. */
export function findTimes(text: string): TimeMark[] {
  const marks: TimeMark[] = [];
  for (const m of text.matchAll(MARK)) {
    const bracketed = m[1] !== undefined;
    const time = (m[1] ?? m[2])!;
    const seconds = parseTime(time);
    if (seconds === undefined) continue;
    const start = bracketed ? m.index : m.index + m[0].indexOf(time);
    marks.push({ start, end: bracketed ? m.index + m[0].length : start + time.length, seconds });
  }
  return marks;
}
