/**
 * The parts of a note the note view draws apart from its words: the
 * properties at its top (front matter) and the colours of its code.
 */

/** A note's front matter (`---` lines around `key: value` lines at its very top) and the rest of it. */
export function frontMatter(text: string): { props: Array<{ key: string; value: string }>; body: string } {
  const m = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { props: [], body: text };
  const props: Array<{ key: string; value: string }> = [];
  let list: { key: string; value: string } | undefined;
  for (const line of m[1]!.split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && list) {
      list.value = list.value ? `${list.value}, ${unquote(item[1]!)}` : unquote(item[1]!);
      continue;
    }
    const pair = /^([\w][\w .-]*?)\s*:\s*(.*)$/.exec(line);
    if (!pair) {
      if (line.trim()) return { props: [], body: text };
      continue;
    }
    const value = pair[2]!.trim().replace(/^\[(.*)\]$/, (_, inner: string) => inner.split(",").map((v) => unquote(v.trim())).join(", "));
    list = { key: pair[1]!, value: unquote(value) };
    props.push(list);
  }
  return { props, body: text.slice(m[0].length) };
}

function unquote(value: string): string {
  return /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
}

export type CodeToken = { kind: "plain" | "comment" | "keyword" | "string" | "number"; text: string };

/** Words most languages a note quotes use for their structure; enough to colour code, not to read it. */
const KEYWORDS = new Set(
  "and as async await break case catch class const continue def default del do elif else enum except export extends false finally fn for from func function if import in interface is lambda let match new nil none not null of or pass pub raise return self static struct switch this throw true try type use var void while with yield None True False".split(" "),
);

const TOKEN = /(\/\/[^\n]*|#[^\n]*|--[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?\b)|([A-Za-z_][\w]*)/g;

/**
 * Code split into runs to colour: comments, strings, numbers and keywords;
 * the rest plain. It reads no language in particular. A `#` or `--` opens a
 * comment only at a line's start or after a space, so `a--` and `#include`
 * inside words stay code.
 */
export function codeTokens(code: string): CodeToken[] {
  const out: CodeToken[] = [];
  let at = 0;
  const push = (kind: CodeToken["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  for (const m of code.matchAll(TOKEN)) {
    const [whole, comment, str, num, word] = m;
    const before = code[m.index - 1];
    if (comment && /^(#|--)/.test(comment) && before !== undefined && !/\s/.test(before)) continue;
    if (m.index > at) push("plain", code.slice(at, m.index));
    if (comment) push("comment", whole);
    else if (str) push("string", whole);
    else if (num) push("number", whole);
    else push(word && KEYWORDS.has(word) ? "keyword" : "plain", whole);
    at = m.index + whole.length;
  }
  if (at < code.length) push("plain", code.slice(at));
  return out;
}
