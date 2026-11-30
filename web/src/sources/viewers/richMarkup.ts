export type RichRun = { kind: "text" | "code" | "codeBlock" | "math" | "displayMath" | "wiki"; text: string };

function escaped(text: string, at: number): boolean {
  let slashes = 0;
  while (at > 0 && text[--at] === "\\") slashes++;
  return slashes % 2 === 1;
}

/** Scan code first so examples never become formulas or source links. */
export function richRuns(text: string): RichRun[] {
  const runs: RichRun[] = [];
  let plain = 0;
  const add = (at: number, end: number, kind: RichRun["kind"], value: string) => {
    if (at > plain) runs.push({ kind: "text", text: text.slice(plain, at) });
    runs.push({ kind, text: value });
    plain = end;
    return end;
  };
  for (let i = 0; i < text.length;) {
    if (escaped(text, i)) { i++; continue; }
    const fence = /^(?:`{3,}|~{3,})[^\n]*\n/.exec(text.slice(i));
    if (fence && (i === 0 || text[i - 1] === "\n")) {
      const marker = fence[0].match(/^[`~]+/)![0];
      const rest = text.slice(i + fence[0].length);
      const close = new RegExp(`^${marker[0]}{${marker.length},}[^\\S\\n]*(?:\\n|$)`, "m").exec(rest);
      const end = close ? i + fence[0].length + close.index + close[0].length : text.length;
      i = add(i, end, "codeBlock", close ? rest.slice(0, close.index).replace(/\n$/, "") : rest);
      continue;
    }
    if (text[i] === "`") {
      const marker = /^`+/.exec(text.slice(i))![0];
      const end = text.indexOf(marker, i + marker.length);
      if (end >= 0) { i = add(i, end + marker.length, "code", text.slice(i + marker.length, end)); continue; }
    }
    if (text.startsWith("[[", i)) {
      const end = text.indexOf("]]", i + 2);
      if (end >= 0 && !text.slice(i, end).includes("\n")) { i = add(i, end + 2, "wiki", text.slice(i + 2, end)); continue; }
    }
    const opener = ["$$", "\\[", "\\(", "$"].find((s) => text.startsWith(s, i));
    if (opener) {
      const closer = opener === "\\[" ? "\\]" : opener === "\\(" ? "\\)" : opener;
      const start = i + opener.length;
      let end = text.indexOf(closer, start);
      while (end >= 0 && escaped(text, end)) end = text.indexOf(closer, end + closer.length);
      const value = end >= 0 ? text.slice(start, end) : "";
      // Dollar amounts and whitespace next to a single dollar are prose.
      if (end >= 0 && value.trim() && (opener !== "$" || (!/^\s|\s$/.test(value) && !value.includes("\n") && !/^\d/.test(text.slice(end + 1))))) {
        i = add(i, end + closer.length, opener === "$$" || opener === "\\[" ? "displayMath" : "math", value);
        continue;
      }
    }
    const env = /^\\begin\{(equation\*?|align\*?|gather\*?|displaymath|math)\}/.exec(text.slice(i));
    if (env) {
      const closer = `\\end{${env[1]}}`;
      const start = i + env[0].length;
      const end = text.indexOf(closer, start);
      if (end >= 0) {
        const value = text.slice(start, end);
        i = add(i, end + closer.length, env[1] === "math" ? "math" : "displayMath", env[1]?.startsWith("align") ? `\\begin{aligned}${value}\\end{aligned}` : value);
        continue;
      }
    }
    i++;
  }
  if (plain < text.length) runs.push({ kind: "text", text: text.slice(plain) });
  return runs;
}

export function hasRichMarkup(title: string, kind: string, text: string): boolean {
  return /\.tex$/i.test(title.trim()) || /^(?:tex|latex|application\/x-(?:la)?tex)$/i.test(kind) || richRuns(text).some((r) => ["math", "displayMath", "wiki"].includes(r.kind));
}
