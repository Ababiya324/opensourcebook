import { useMemo } from "react";
import { chatTurns } from "./chatTranscript";
import { MathSourceText } from "./MathSourceText";
import "./rich-viewers.css";

// eslint-disable-next-line react-refresh/only-export-components
export { looksLikeChatTranscript } from "./chatTranscript";

export function ChatViewer({ text }: { text: string }) {
  const { intro, turns } = useMemo(() => chatTurns(text), [text]);
  const speakers = [...new Set(turns.map((turn) => turn.speaker))];
  return <div className="rsv-chat">
    {intro && <div className="rsv-chat-intro"><MathSourceText text={intro} /></div>}
    {turns.length > 0 && <ol aria-label="Conversation">{turns.map((turn, i) => <li key={i} className={`rsv-chat-turn rsv-chat-side-${speakers.indexOf(turn.speaker) % 2}`}>
      <header><strong>{turn.speaker}</strong>{turn.timestamp && <span className="rsv-chat-time">{turn.timestamp}</span>}</header>
      <MathSourceText text={turn.text} />
    </li>)}</ol>}
  </div>;
}
