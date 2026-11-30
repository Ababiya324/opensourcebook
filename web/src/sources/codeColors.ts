/**
 * Syntax colours for a code block in a source (a code file, a repo, a notebook's cells): its comments, strings,
 * numbers and keywords, by the language the block names. One small reader for every language, not a parser per
 * language: it knows each family's comments and a shared list of keywords, which is enough to read code at a glance.
 * A block with no language, or text and output blocks, is left plain.
 */
export type CodeTokenKind = "keyword" | "string" | "number" | "comment";
export interface CodeToken {
  text: string;
  kind?: CodeTokenKind;
}

/** Languages whose line comments start with `#`. */
const HASH = new Set(["python", "ruby", "bash", "sh", "shell", "zsh", "fish", "yaml", "toml", "r", "perl", "makefile", "dockerfile", "elixir", "julia", "nim", "powershell", "hcl", "cmake", "ini", "graphql", "nix", "tcl", "coffeescript"]);
/** Languages whose line comments start with `--`. */
const DASH = new Set(["sql", "haskell", "lua", "elm", "ada", "vhdl"]);
/** Languages whose keywords are written in any case. */
const ANY_CASE = new Set(["sql"]);
/** Blocks that are not code. */
const PLAIN = new Set(["", "text", "output", "plaintext", "txt", "markdown", "md", "console", "log"]);

const KEYWORDS = new Set(
  (
    "if else elif elsif unless for foreach while do loop until return function func fn def class struct enum interface trait impl type typedef " +
    "import from export as package module mod use using namespace require include extends implements with yield await async " +
    "const let var val mut static final public private protected internal abstract override virtual readonly sealed " +
    "new delete try catch except finally throw throws raise break continue switch case default match when goto pass " +
    "in is not and or of instanceof typeof sizeof lambda where select insert update create table into values set alter drop join on group by order having limit " +
    "true false null nil none undefined self this super void int float double char bool boolean string long short unsigned byte " +
    "then end begin local global nonlocal assert del print echo fi esac elif done"
  ).split(" "),
);
const ANY_CASE_KEYWORDS = new Set([...KEYWORDS].map((word) => word.toUpperCase()));
/** Words that are keywords in their capitalised form (Python's constants). */
const CAPITALISED = new Set(["True", "False", "None", "Self"]);

function scanner(lang: string): RegExp {
  const comments = HASH.has(lang) ? ["#[^\\n]*"] : DASH.has(lang) ? ["--[^\\n]*", "\\{-[\\s\\S]*?-\\}"] : lang === "css" || lang === "scss" || lang === "less" ? ["\\/\\*[\\s\\S]*?\\*\\/"] : ["\\/\\/[^\\n]*", "\\/\\*[\\s\\S]*?\\*\\/"];
  if (lang === "html" || lang === "xml" || lang === "vue" || lang === "svelte") comments.push("<!--[\\s\\S]*?-->");
  const strings = ['"""[\\s\\S]*?"""', "'''[\\s\\S]*?'''", '"(?:[^"\\\\\\n]|\\\\.)*"', "'(?:[^'\\\\\\n]|\\\\.)*'", "`(?:[^`\\\\]|\\\\.)*`"];
  const number = "\\b(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\\d[\\d_]*(?:\\.\\d[\\d_]*)?(?:[eE][+-]?\\d+)?)\\b";
  const word = "[A-Za-z_$][\\w$]*";
  return new RegExp(`(${comments.join("|")})|(${strings.join("|")})|(${number})|(${word})`, "g");
}

/** The code cut into runs, each coloured or plain; joined, the runs are the code exactly. */
export function codeTokens(code: string, language: string | undefined): CodeToken[] {
  const lang = (language ?? "").trim().toLowerCase().split(/\s+/)[0] ?? "";
  if (PLAIN.has(lang)) return [{ text: code }];
  const tokens: CodeToken[] = [];
  let at = 0;
  const push = (text: string, kind?: CodeTokenKind) => {
    if (!text) return;
    const last = tokens[tokens.length - 1];
    if (!kind && last && !last.kind) last.text += text;
    else tokens.push(kind ? { text, kind } : { text });
  };
  for (const match of code.matchAll(scanner(lang))) {
    push(code.slice(at, match.index));
    const [text, comment, string, number, word] = match;
    if (comment) push(text, "comment");
    else if (string) push(text, "string");
    else if (number) push(text, "number");
    else if (word && (KEYWORDS.has(word) || CAPITALISED.has(word) || (ANY_CASE.has(lang) && ANY_CASE_KEYWORDS.has(word)))) push(text, "keyword");
    else push(text);
    at = match.index + text.length;
  }
  push(code.slice(at));
  return tokens;
}
