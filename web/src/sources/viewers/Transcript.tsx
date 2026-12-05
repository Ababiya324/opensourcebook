import type { Ref } from "react";
import { formatTime, type TimeMark } from "./timestamps";
import { t } from "../../strings";

/** One line of a transcript: the time it starts at (none for words before the first time) and where its words are in the text. */
export interface TranscriptLine {
  seconds?: number;
  start: number;
  end: number;
}

/** What may sit between a time and the words said at it: `0:42 - words`, `[0:42] | words`. */
const LEAD = /^[\s\-–—|:.,)\]]*/;

/**
 * A transcript's lines, one per time written in it: each runs from its time
 * to the next one, its words without the time and the marks after it.
 * Words before the first time are a line of their own, with no time.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function transcriptLines(text: string, marks: readonly TimeMark[]): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  const words = (from: number, to: number, seconds?: number) => {
    const lead = LEAD.exec(text.slice(from, to))?.[0].length ?? 0;
    let start = from + lead;
    let end = to;
    while (end > start && /\s/.test(text[end - 1]!)) end--;
    while (start < end && /\s/.test(text[start]!)) start++;
    if (end > start || seconds !== undefined) lines.push({ ...(seconds !== undefined ? { seconds } : {}), start, end: Math.max(start, end) });
  };
  if (marks.length === 0 || marks[0]!.start > 0) words(0, marks[0]?.start ?? text.length);
  marks.forEach((m, i) => words(m.end, marks[i + 1]?.start ?? text.length, m.seconds));
  return lines;
}

/** The line being said at `now` seconds: the last one whose time has come. */
// eslint-disable-next-line react-refresh/only-export-components
export function lineAt(lines: readonly TranscriptLine[], now: number | undefined): number {
  if (now === undefined) return -1;
  let at = -1;
  lines.forEach((l, i) => {
    if (l.seconds !== undefined && l.seconds <= now + 0.25) at = i;
  });
  return at;
}

/**
 * A recording's transcript below its player: one row a line, its time as a
 * button that moves the player there. The line being said is lit, and the
 * cited words are marked (`mark` gets the first row that holds them, to
 * scroll to).
 */
export function Transcript({ text, marks, now, seek, marked, mark, cite }: {
  text: string;
  marks: readonly TimeMark[];
  now: number | undefined;
  seek: (seconds: number) => void;
  marked: [number, number] | undefined;
  mark: Ref<HTMLElement>;
  cite?: number;
}) {
  const lines = transcriptLines(text, marks);
  const playing = lineAt(lines, now);
  const on = (l: TranscriptLine) => marked !== undefined && marked[1] > l.start && marked[0] < l.end;
  const first = lines.findIndex(on);
  return (
    <section className="vw-transcript" aria-label={t("sourceViewer.transcript")}>
      <p className="vw-transcript-hint">{t("sourceViewer.transcriptHint")}</p>
      <ol>
        {lines.map((l, i) => {
          const cited = on(l);
          const from = cited ? Math.max(l.start, marked![0]) : l.end;
          const to = cited ? Math.min(l.end, marked![1]) : l.end;
          return (
            <li key={l.start} className={`vw-line${i === playing ? " now" : ""}${cited ? " cited" : ""}`} aria-current={i === playing ? "true" : undefined}>
              {l.seconds !== undefined ? (
                <button type="button" className="vw-time" aria-label={t("sourceViewer.playFrom", { time: formatTime(l.seconds) })} onClick={() => seek(l.seconds!)}>
                  {formatTime(l.seconds)}
                </button>
              ) : (
                <span className="vw-time none" />
              )}
              <span className="vw-words">
                {text.slice(l.start, from)}
                {cited && (
                  <mark className="spot" {...(i === first ? { ref: mark, ...(cite !== undefined ? { "data-cite": cite } : {}) } : {})}>
                    {text.slice(from, to)}
                  </mark>
                )}
                {cited && text.slice(to, l.end)}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
