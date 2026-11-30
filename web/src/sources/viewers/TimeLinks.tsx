import type { ReactNode } from "react";
import { formatTime, type TimeMark } from "./timestamps";

/** The text from `from` to `to`, with the times in it as buttons that move the player above; the rest stays words. */
export function TimeLinks({ text, marks, from, to, seek }: { text: string; marks: readonly TimeMark[]; from: number; to: number; seek: (seconds: number) => void }) {
  const out: ReactNode[] = [];
  let at = from;
  for (const m of marks) {
    if (m.start < from || m.end > to) continue;
    out.push(text.slice(at, m.start));
    out.push(
      <button key={m.start} type="button" className="vw-time" aria-label={`Play from ${formatTime(m.seconds)}`} onClick={() => seek(m.seconds)}>
        {text.slice(m.start, m.end)}
      </button>,
    );
    at = m.end;
  }
  out.push(text.slice(at, to));
  return <>{out}</>;
}
