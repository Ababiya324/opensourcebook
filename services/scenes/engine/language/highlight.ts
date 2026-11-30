// Code shown without running, its words colored by what they are: keywords, strings, numbers, comments, names of
// functions and types. A small tokenizer per family of languages, carried across lines for block comments and long
// strings, and paints worked out from the style's own palette for the surface the code sits on, so it reads in every
// style and never names one.
import { blend, contrast } from "../style/color.ts";
import { fromOklab, oklab } from "../style/design.ts";
import type { Theme } from "../core/types.ts";

export type TokenKind = "plain" | "keyword" | "type" | "function" | "string" | "number" | "constant" | "comment" | "punct" | "tag" | "attr";
export type Token = { text: string; kind: TokenKind };

type Lang = {
  keywords?: string;
  types?: string;
  constants?: string;
  line?: string[]; // what starts a comment to the end of the line
  block?: [string, string][]; // comments that may span lines
  strings?: string[]; // quotes, longest first; a quote of three, or a backtick, may span lines
  caseless?: boolean; // keywords in any case (SQL)
  mode?: "markup" | "css" | "json" | "shell";
};

const C_LIKE = { line: ["//"], block: [["/*", "*/"]] as [string, string][], strings: ['"', "'"] };
const LANGS: Record<string, Lang> = {
  python: { keywords: "and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case", types: "int float str bool list dict set tuple bytes object range len type", constants: "True False None self cls", line: ["#"], strings: ['"""', "'''", '"', "'"] },
  javascript: { ...C_LIKE, strings: ['"', "'", "`"], keywords: "async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while yield as interface type enum implements private public protected readonly declare namespace keyof", types: "string number boolean any unknown never void object Array Map Set Promise Record", constants: "true false null undefined NaN Infinity console" },
  c: { ...C_LIKE, keywords: "auto break case const continue default do else enum extern for goto if inline register return sizeof static struct switch typedef union volatile while #include #define #ifdef #ifndef #endif #if #else #pragma", types: "int char float double long short signed unsigned void bool size_t FILE uint8_t uint32_t int64_t", constants: "NULL true false EOF stdin stdout stderr" },
  cpp: { ...C_LIKE, keywords: "auto break case catch class const constexpr continue default delete do else enum explicit extern for friend goto if inline namespace new noexcept operator private protected public return sizeof static struct switch template this throw try typedef typename union using virtual volatile while #include #define #ifdef #ifndef #endif #if #else #pragma", types: "int char float double long short signed unsigned void bool size_t string vector map set pair unique_ptr shared_ptr std", constants: "nullptr NULL true false cout cin endl" },
  java: { ...C_LIKE, keywords: "abstract assert break case catch class continue default do else enum extends final finally for if implements import instanceof interface new package private protected public return static super switch synchronized this throw throws try var void volatile while record", types: "int long short byte char float double boolean String Integer List Map ArrayList HashMap Object", constants: "true false null System" },
  csharp: { ...C_LIKE, keywords: "abstract as async await base break case catch class const continue default do else enum foreach for if in interface internal is namespace new out override private protected public readonly ref return sealed static struct switch this throw try using var virtual void while yield", types: "int long float double decimal bool char string object List Dictionary Task", constants: "true false null Console" },
  rust: { ...C_LIKE, keywords: "as async await break const continue crate else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while", types: "i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 usize isize f32 f64 bool char str String Vec Option Result Box HashMap", constants: "true false None Some Ok Err" },
  go: { ...C_LIKE, strings: ['"', "'", "`"], keywords: "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var", types: "int int8 int16 int32 int64 uint uint8 uint32 uint64 float32 float64 string bool byte rune error any", constants: "true false nil iota fmt" },
  kotlin: { ...C_LIKE, strings: ['"""', '"', "'"], keywords: "as break class continue do else for fun if in interface is object package return super this throw try typealias val var when while import private public override data sealed", types: "Int Long Double Float Boolean String Char List Map Set Unit Any", constants: "true false null println" },
  swift: { ...C_LIKE, strings: ['"""', '"'], keywords: "as break case class continue default defer do else enum extension for func guard if import in init let protocol return self struct switch throw try var where while private public static", types: "Int Double Float Bool String Character Array Dictionary Set Optional", constants: "true false nil print" },
  ruby: { line: ["#"], strings: ['"', "'"], keywords: "alias and begin break case class def do else elsif end ensure for if in module next not or redo rescue retry return self super then unless until when while yield require puts", constants: "true false nil" },
  php: { ...C_LIKE, line: ["//", "#"], keywords: "abstract as break case catch class const continue default do echo else elseif extends final for foreach function if implements interface namespace new private protected public return static switch throw try use var while", constants: "true false null" },
  sql: { line: ["--"], block: [["/*", "*/"]], strings: ["'", '"'], caseless: true, keywords: "select from where and or not insert into values update set delete create table drop alter add join left right inner outer full on as group by order having limit offset distinct union all case when then else end in is null like between exists primary key foreign references index view with asc desc count sum avg min max", types: "int integer bigint varchar char text date timestamp boolean decimal float real serial" },
  bash: { line: ["#"], strings: ['"', "'"], mode: "shell", keywords: "if then else elif fi for while until do done case esac in function return export local readonly echo cd ls cat grep sed awk exit source set unset printf read", constants: "true false" },
  html: { block: [["<!--", "-->"]], strings: ['"', "'"], mode: "markup" },
  css: { block: [["/*", "*/"]], strings: ['"', "'"], mode: "css", keywords: "@media @import @keyframes @font-face !important" },
  json: { strings: ['"'], mode: "json", constants: "true false null" },
  other: { line: ["//", "#"], block: [["/*", "*/"]], strings: ['"', "'", "`"], keywords: "if else elif for while do return function def fn func class struct import from let var const new try catch throw switch case break continue", constants: "true false null nil None True False" },
};
const ALIASES: Record<string, string> = { py: "python", js: "javascript", jsx: "javascript", ts: "javascript", tsx: "javascript", typescript: "javascript", node: "javascript", h: "c", "c++": "cpp", cc: "cpp", hpp: "cpp", "c#": "csharp", cs: "csharp", rs: "rust", golang: "go", kt: "kotlin", rb: "ruby", sh: "bash", shell: "bash", zsh: "bash", console: "bash", xml: "html", svg: "html", scss: "css", postgres: "sql", mysql: "sql", sqlite: "sql", text: "other", code: "other", pseudocode: "other" };

/** The languages a code block colors, by the name a scene writes after `lang=`. */
export const LANGUAGES: readonly string[] = [...Object.keys(LANGS), ...Object.keys(ALIASES)];
export const languageName = (lang: string): string | undefined => {
  const k = lang.trim().toLowerCase();
  return LANGS[k] ? k : ALIASES[k];
};

const WORD = /^[A-Za-z_$#@][\w$]*/;
const NUMBER = /^(?:0x[\da-f_]+|0b[01_]+|(?:\d[\d_]*\.?\d*|\.\d+)(?:e[+-]?\d+)?)[a-z]*/i;
const set = (s?: string) => new Set((s ?? "").split(/\s+/).filter(Boolean));

/** Every line of a block cut into colored words. Comments and long strings carry from one line to the next. */
export function highlight(lines: string[], lang: string): Token[][] {
  const name = languageName(lang);
  if (!name) throw new Error(`lang=${lang} is not a language code is colored in. It knows ${Object.keys(LANGS).join(", ")} (and ${Object.keys(ALIASES).join(", ")}); lang=other colors any other`);
  const L = LANGS[name]!;
  const caseless = !!L.caseless;
  const keywords = set(caseless ? L.keywords?.toLowerCase() : L.keywords);
  const types = set(caseless ? L.types?.toLowerCase() : L.types);
  const constants = set(L.constants);
  const strings = [...(L.strings ?? [])].sort((a, b) => b.length - a.length);
  let open: { kind: TokenKind; close: string; escapes: boolean } | undefined; // a comment or string still open from the line before
  let inTag = false; // markup: inside < ... >
  return lines.map((line) => {
    const out: Token[] = [];
    const push = (text: string, kind: TokenKind) => {
      if (!text) return;
      const last = out.at(-1);
      if (last && last.kind === kind) last.text += text;
      else out.push({ text, kind });
    };
    // Where a string or comment closes, from i on, or -1.
    const closing = (from: number, close: string, escapes: boolean) => {
      for (let j = from; j <= line.length - close.length; j++) {
        if (escapes && line[j] === "\\") {
          j++;
          continue;
        }
        if (line.startsWith(close, j)) return j;
      }
      return -1;
    };
    let i = 0;
    let colon = false; // css: past the colon of a declaration
    while (i < line.length) {
      if (open) {
        const end = closing(i, open.close, open.escapes);
        const to = end < 0 ? line.length : end + open.close.length;
        push(line.slice(i, to), open.kind);
        i = to;
        if (end >= 0) open = undefined;
        continue;
      }
      const rest = line.slice(i);
      const ws = /^\s+/.exec(rest);
      if (ws) {
        push(ws[0], "plain");
        i += ws[0].length;
        continue;
      }
      if (L.line?.some((m) => rest.startsWith(m)) && !(L.mode === "shell" && i > 0 && /\S/.test(line[i - 1]!))) {
        push(rest, "comment");
        break;
      }
      const block = L.block?.find(([a]) => rest.startsWith(a));
      if (block) {
        open = { kind: "comment", close: block[1], escapes: false };
        push(block[0], "comment");
        i += block[0].length;
        continue;
      }
      const quote = strings.find((q) => rest.startsWith(q));
      if (quote && !(L.mode === "markup" && !inTag)) {
        const end = closing(i + quote.length, quote, true);
        if (end < 0) {
          push(rest, "string");
          if (quote.length === 3 || quote === "`") open = { kind: "string", close: quote, escapes: true };
          break;
        }
        const text = line.slice(i, end + quote.length);
        i = end + quote.length;
        // A JSON key is the string before a colon.
        push(text, L.mode === "json" && /^\s*:/.test(line.slice(i)) ? "attr" : "string");
        continue;
      }
      if (L.mode === "markup") {
        const tag = /^<\/?([A-Za-z][\w:-]*)/.exec(rest);
        if (tag) {
          push(tag[0].slice(0, tag[0].length - tag[1]!.length), "punct");
          push(tag[1]!, "tag");
          i += tag[0].length;
          inTag = true;
          continue;
        }
        if (inTag) {
          const close = /^\/?>/.exec(rest);
          if (close) {
            push(close[0], "punct");
            i += close[0].length;
            inTag = false;
            continue;
          }
          const attr = /^[A-Za-z_:][\w:.-]*/.exec(rest);
          if (attr) {
            push(attr[0], "attr");
            i += attr[0].length;
            continue;
          }
          push(line[i]!, "punct");
          i++;
          continue;
        }
        const words = /^[^<]+/.exec(rest)!;
        push(words[0], words[0].startsWith("&") ? "constant" : "plain");
        i += words[0].length;
        continue;
      }
      if (L.mode === "css") {
        if (rest.startsWith("{") || rest.startsWith("}") || rest.startsWith(";")) colon = false;
        if (rest.startsWith(":") && [...out].reverse().find((t) => t.text.trim())?.kind === "attr") colon = true;
        const at = /^@[\w-]+/.exec(rest);
        if (at) {
          push(at[0], "keyword");
          i += at[0].length;
          continue;
        }
        const hex = colon && /^#[\da-f]{3,8}\b/i.exec(rest);
        if (hex) {
          push(hex[0], "number");
          i += hex[0].length;
          continue;
        }
        const name = /^[.#]?-?[A-Za-z_][\w-]*/.exec(rest);
        if (name) {
          // A property is a name before a colon whose value runs to a semicolon or the end, not a selector before `{`.
          const tail = rest.slice(name[0].length);
          const prop = !colon && name[0][0] !== "." && name[0][0] !== "#" && /^\s*:[^{]*(?:;|}|$)/.test(tail);
          push(name[0], prop ? "attr" : colon ? (/^\s*\(/.test(rest.slice(name[0].length)) ? "function" : "constant") : "tag");
          i += name[0].length;
          continue;
        }
      }
      if (L.mode === "shell") {
        const v = /^\$(?:\{[^}]*\}|[A-Za-z_]\w*|\d|[@#?$!*])/.exec(rest);
        if (v) {
          push(v[0], "constant");
          i += v[0].length;
          continue;
        }
        const flag = (i === 0 || /\s/.test(line[i - 1]!)) && /^--?[A-Za-z][\w-]*/.exec(rest);
        if (flag) {
          push(flag[0], "attr");
          i += flag[0].length;
          continue;
        }
      }
      // An include's file name in angle brackets reads as a string.
      const included = rest[0] === "<" && [...out].reverse().find((t) => t.text.trim())?.text === "#include" && /^<[^>]*>/.exec(rest);
      if (included) {
        push(included[0], "string");
        i += included[0].length;
        continue;
      }
      // A string's prefix (f"...", r'...', b"...") belongs to the string.
      const prefix = /^[rbfuRBFU]{1,2}(?=["'])/.exec(rest);
      if (prefix && !(i > 0 && /[\w$]/.test(line[i - 1]!)) && strings.some((q) => rest.startsWith(q, prefix[0].length))) {
        const q = strings.find((x) => rest.startsWith(x, prefix[0].length))!;
        const end = closing(i + prefix[0].length + q.length, q, true);
        const to = end < 0 ? line.length : end + q.length;
        push(line.slice(i, to), "string");
        if (end < 0 && q.length === 3) open = { kind: "string", close: q, escapes: true };
        i = to;
        continue;
      }
      const prevWord = i > 0 && /[\w$]/.test(line[i - 1]!);
      const num = !prevWord && NUMBER.exec(rest);
      if (num && /\d/.test(num[0])) {
        push(num[0], "number");
        i += num[0].length;
        continue;
      }
      const word = WORD.exec(rest);
      if (word && !prevWord) {
        let w = word[0];
        // `#` and `@` start a word only where the language means it: a directive (#include) or a decorator (@property).
        if (w[0] === "#" && !keywords.has(w)) w = "";
        if (w) {
          const key = caseless ? w.toLowerCase() : w;
          const after = line.slice(i + w.length);
          const kind: TokenKind = keywords.has(key) ? "keyword"
            : types.has(key) ? "type"
            : constants.has(w) || (L.mode !== "shell" && /^[A-Z][A-Z0-9_]+$/.test(w)) ? "constant"
            : w[0] === "@" ? "function"
            : /^\s*\(/.test(after) || /^!\s*[([{]/.test(after) || (L.mode === "shell" && out.every((t) => t.kind === "plain" && !t.text.trim())) ? "function"
            : /^[A-Z][a-z]/.test(w) && L.mode !== "shell" ? "type"
            : "plain";
          push(w, kind);
          i += w.length;
          continue;
        }
      }
      if (word) {
        push(word[0], "plain");
        i += word[0].length;
        continue;
      }
      push(line[i]!, /[A-Za-z0-9_]/.test(line[i]!) ? "plain" : "punct");
      i++;
    }
    return out;
  });
}

export type Paint = { color: string; weight?: number };
const hex = (theme: Theme, name: string | undefined) => (name && /^#/.test(name) ? name : theme.colors[name ?? ""] ?? undefined);

// A color made darker or lighter, keeping its hue, until it reads on the back at the contrast small words need; if
// no lightness of that hue does, it moves toward the ink instead.
function readable(color: string, ink: string, back: string, need: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(color) || !/^#[0-9a-f]{6}$/i.test(back)) return color;
  if (contrast(color, back) >= need) return color;
  const [L, a, b] = oklab(color);
  const dir = oklab(back)[0] > 0.6 ? -1 : 1;
  for (let k = 1; k <= 20; k++) {
    const c = fromOklab(Math.min(1, Math.max(0, L + dir * k * 0.03)), a, b);
    if (contrast(c, back) >= need) return c;
  }
  for (let t = 0.1; t <= 1.0001; t += 0.1) {
    const c = blend(color, ink, t);
    if (contrast(c, back) >= need) return c;
  }
  return ink;
}
// The same lightness and strength of color, a quarter turn round the hue circle: a third color that belongs with the two.
const turned = (color: string): string => {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
  const [L, a, b] = oklab(color);
  return fromOklab(L, -b, a);
};

/**
 * The paint of each kind of word, from the style's palette on the surface behind the code: keywords in the accent,
 * strings in the highlight, numbers and constants in the accent's hue turned a quarter round, types leaning from the
 * ink toward the accent, comments stepping back toward the surface, each made darker or lighter until it reads there.
 */
export function tokenPaints(theme: Theme, back: string | undefined, plain: string | undefined): Record<TokenKind, Paint> {
  const surface = hex(theme, back && !back.startsWith("picture:") ? back : "paper") ?? "#ffffff";
  const ink = hex(theme, plain) ?? hex(theme, "ink") ?? (contrast("#000000", surface) > contrast("#ffffff", surface) ? "#000000" : "#ffffff");
  const accent = hex(theme, "accent") ?? ink;
  const high = hex(theme, "highlight") ?? accent;
  const need = 4.5;
  const r = (c: string, n = need) => readable(c, ink, surface, n);
  return {
    plain: { color: ink },
    punct: { color: r(blend(ink, surface, 0.3)) },
    keyword: { color: r(accent), weight: 700 },
    tag: { color: r(accent) },
    string: { color: r(high) },
    number: { color: r(turned(accent)) },
    constant: { color: r(turned(accent)) },
    type: { color: r(blend(accent, ink, 0.45)) },
    attr: { color: r(blend(accent, ink, 0.45)) },
    function: { color: ink, weight: 700 },
    comment: { color: r(blend(ink, surface, 0.5), 3) },
  };
}
