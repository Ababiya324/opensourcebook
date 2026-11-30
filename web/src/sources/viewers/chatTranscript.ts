interface ChatTurn { speaker: string; timestamp?: string; text: string }

function turnStart(line: string): Omit<ChatTurn, "text"> & { text: string } | null {
  const role = /^(?:#{2,6}\s+(User|Assistant)(?=\s|:|$)\s*:?\s*|\*\*(User|Assistant):?\*\*\s*:?\s*)(.*)$/i.exec(line);
  if (role) return { speaker: (role[1] || role[2])!.replace(/^./, (c) => c.toUpperCase()), text: role[3] ?? "" };
  const stamped = /^\[([^\]]+)\]\s+([^:\n]+):\s?(.*)$/.exec(line);
  if (stamped && /\d/.test(stamped[1]!)) return { speaker: stamped[2]!.trim(), timestamp: stamped[1], text: stamped[3]! };
  const named = /^\*\*(.+?)\*\*\s+\(([^)]+)\):\s?(.*)$/.exec(line);
  if (named && /\d/.test(named[2]!)) return { speaker: named[1]!, timestamp: named[2], text: named[3]! };
  return null;
}

export function chatTurns(text: string): { intro: string; turns: ChatTurn[] } {
  const turns: ChatTurn[] = [];
  const intro: string[] = [];
  let fence: string | undefined;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    const start = !fence && !marker ? turnStart(line) : null;
    if (start) turns.push(start);
    else if (turns.length) turns[turns.length - 1]!.text += `\n${line}`;
    else intro.push(line);
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = undefined;
    }
  }
  return { intro: intro.join("\n").trim(), turns: turns.map((turn) => ({ ...turn, text: turn.text.trim() })) };
}

export function looksLikeChatTranscript(title: string, kind: string, text: string): boolean {
  const { turns } = chatTurns(text);
  return turns.length >= 2 || (turns.length === 1 && /\b(chat|conversation|transcript|whatsapp|telegram|chatgpt|claude)\b/i.test(`${title} ${kind}`));
}
