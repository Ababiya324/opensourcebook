import { useMemo } from "react";
import { chatTurns, splitStamp } from "./chatTranscript";
import { MathSourceText } from "./MathSourceText";
import "./rich-viewers.css";
import { t } from "../../strings";

// eslint-disable-next-line react-refresh/only-export-components
export { looksLikeChatTranscript } from "./chatTranscript";

/** How many speaker colours there are (`.rsv-tone-0` to `-5` in rich-viewers.css); a seventh speaker takes the first again. */
const TONES = 6;

/**
 * A chat drawn as a conversation: a line saying who and how much, then each
 * turn with its speaker's initial in their own colour, their name and time,
 * and what they said. A new day gets a line of its own.
 */
export function ChatViewer({ text, source }: { text: string; source?: { title: string } }) {
  const { intro, turns } = useMemo(() => chatTurns(text), [text]);
  // Each speaker keeps one colour through the conversation, in the order they first speak.
  const speakers = [...new Set(turns.map((turn) => turn.speaker))];
  const people = speakers.length;
  const summary = [source?.title, t(people === 1 ? "sourceViewer.personOne" : "sourceViewer.personMany", { n: people }), t(turns.length === 1 ? "sourceViewer.messageOne" : "sourceViewer.messageMany", { n: turns.length })].filter(Boolean).join(" · ");
  const { days, newDay } = useMemo(() => {
    const days = turns.map((turn) => (turn.timestamp ? splitStamp(turn.timestamp) : {}));
    // A day is said where it changes from the last turn that named one.
    const newDay: boolean[] = [];
    let last: string | undefined;
    for (const d of days) {
      newDay.push(d.day !== undefined && d.day !== last);
      if (d.day !== undefined) last = d.day;
    }
    return { days, newDay };
  }, [turns]);
  return <div className="rsv-chat">
    {turns.length > 0 && <p className="rsv-chat-sum">{summary}</p>}
    {intro && <div className="rsv-chat-intro"><MathSourceText text={intro} /></div>}
    {turns.length > 0 && <ol aria-label={t("sourceViewer.conversation")}>{turns.map((turn, i) => {
      const stamp = days[i]!;
      return <li key={i} className="rsv-chat-turn">
        {newDay[i] && <p className="rsv-chat-day">{stamp.day}</p>}
        <div className="rsv-chat-msg">
          <span className={`rsv-avatar rsv-tone-${speakers.indexOf(turn.speaker) % TONES}`} aria-hidden="true">{[...turn.speaker.trim()][0]?.toUpperCase() ?? "?"}</span>
          <div className="rsv-chat-body">
            <header><strong>{turn.speaker}</strong>{stamp.time && <span className="rsv-chat-time">{stamp.time}</span>}</header>
            <MathSourceText text={turn.text} />
          </div>
        </div>
      </li>;
    })}</ol>}
  </div>;
}
