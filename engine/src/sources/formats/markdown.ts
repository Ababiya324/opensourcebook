/** Preserve front matter and literal code; make note-app links readable to the ordinary Markdown reader. */
export function cleanNoteMarkdown(raw: string): string {
  let front = "";
  const normalized = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const match = /^(---\n[\s\S]*?\n(?:---|\.\.\.)\s*\n)/.exec(normalized);
  if (match) front = match[0];
  let fence = "";
  return front + normalized.slice(front.length).split("\n").map(line => {
    const f = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (f) { if (!fence) fence = f; else if (f[0] === fence[0] && f.length >= fence.length) fence = ""; return line; }
    if (fence) return line;
    return line.split(/(`+[^`]*`+)/g).map((part, i) => i % 2 ? part : part
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => {
        const [page, heading] = target.split("#");
        return `[${alias ?? (heading ? `${page} › ${heading}` : page)}](${encodeURI(page + ".md").replace(/#/g, "%23")}${heading ? "#" + encodeURIComponent(heading.toLowerCase().replace(/\s+/g, "-")) : ""})`;
      })
      .replace(/(^|\s)#([^#\s]+)#(?=\s|$)/g, "$1#$2")
      .replace(/^(\s*)([\w-]+)::\s*(.*)$/, "$1$2: $3")).join("");
  }).join("\n");
}
