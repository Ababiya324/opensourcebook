export function readSubtitles(raw: string): string {
  const blocks = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n\s*\n/);
  const cues: string[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
    const index = lines.findIndex((line) => /^(?:\d{2,}:)?\d{2}:\d{2}[.,]\d{3}\s+-->\s+(?:\d{2,}:)?\d{2}:\d{2}[.,]\d{3}/.test(line));
    if (index < 0) continue;
    const time = lines[index].split(/\s+-->/)[0].replace(",", ".");
    const body = lines.slice(index + 1).join("\n").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim();
    if (body) cues.push(`[${time}] ${body}`);
  }
  if (!cues.length) throw new Error("No readable subtitle cues were found.");
  return cues.join("\n\n");
}
