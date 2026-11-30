/**
 * A code file (#93), uploaded or linked (a raw file, or a GitHub file link through `github.ts`): read as text with
 * its file name and language, kept as one Markdown code block so the reader draws it as code.
 */
import type { SourceEnvelope } from "../../types";
import { boundedFetch } from "../../net";
import { gaps } from "../limits";
import { depthFor, extensionOf, fileNameOf, readerEnvelope, readTextCapped, type ReadInput, type Reader } from "./reader";

/** File name endings read as code, with the language a code block names. */
export const CODE_LANGUAGES: Readonly<Record<string, string>> = {
  py: "python", pyi: "python", ipy: "python",
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx",
  ts: "typescript", mts: "typescript", cts: "typescript", tsx: "tsx",
  java: "java", kt: "kotlin", kts: "kotlin", scala: "scala", groovy: "groovy", gradle: "groovy",
  c: "c", h: "c", cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp", hxx: "cpp", cs: "csharp", fs: "fsharp",
  go: "go", rs: "rust", swift: "swift", m: "objectivec", mm: "objectivec", dart: "dart", zig: "zig", nim: "nim",
  rb: "ruby", php: "php", pl: "perl", pm: "perl", lua: "lua", r: "r", jl: "julia",
  hs: "haskell", ml: "ocaml", mli: "ocaml", ex: "elixir", exs: "elixir", erl: "erlang", clj: "clojure", cljs: "clojure", elm: "elm", lisp: "lisp", scm: "scheme", rkt: "racket",
  sh: "bash", bash: "bash", zsh: "bash", fish: "fish", ps1: "powershell", bat: "batch", cmd: "batch",
  sql: "sql", graphql: "graphql", gql: "graphql", proto: "protobuf",
  css: "css", scss: "scss", sass: "sass", less: "less", vue: "vue", svelte: "svelte", astro: "astro",
  yaml: "yaml", yml: "yaml", toml: "toml", ini: "ini", cfg: "ini", conf: "ini",
  f90: "fortran", f: "fortran", sol: "solidity", tf: "hcl", hcl: "hcl", nix: "nix",
  cmake: "cmake", mk: "makefile", asm: "asm", s: "asm", v: "verilog", sv: "verilog", vhd: "vhdl", wat: "wasm",
};

/** Files known by their whole name rather than an ending. */
const CODE_NAMES: Readonly<Record<string, string>> = {
  dockerfile: "dockerfile", makefile: "makefile", gnumakefile: "makefile", rakefile: "ruby", gemfile: "ruby", justfile: "makefile", "cmakelists.txt": "cmake",
};

const MAX_CODE_BYTES = 2_000_000;

/** The language a file name says, when it names a code file. */
export function codeLanguage(filename: string | undefined): string | undefined {
  const base = filename?.split(/[\\/]/).pop()?.toLowerCase();
  if (!base) return undefined;
  if (CODE_NAMES[base]) return CODE_NAMES[base];
  const ending = extensionOf(base);
  return ending ? CODE_LANGUAGES[ending] : undefined;
}

/** True when bytes look like text: no NUL in the first 8 KB. */
export function looksLikeText(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 8_192);
  for (const byte of head) if (byte === 0) return false;
  return true;
}

/** A code file as Markdown: its name as a heading and its lines as one code block. */
export function codeMarkdown(name: string, language: string, code: string): string {
  const longest = Math.max(2, ...[...code.matchAll(/`{3,}/g)].map((match) => match[0].length));
  const fence = "`".repeat(longest + 1);
  return `# ${name}\n\n${fence}${language}\n${code.replace(/\s+$/, "")}\n${fence}`;
}

/** Types a browser or a server may send a code file with: text, none, or a few that are wrong for it (`.ts`). */
function takesType(contentType: string): boolean {
  const type = contentType.split(";")[0].trim().toLowerCase();
  return type === "" || type.startsWith("text/") || type === "application/octet-stream" || type.includes("javascript") || type.includes("typescript") || type === "video/mp2t" || type.includes("x-sh") || type.includes("x-python") || type.includes("yaml") || type.includes("toml") || type.includes("sql");
}

export const codeReader: Reader = {
  id: "code",
  kindOf: (url) => (codeLanguage(fileNameOf(url)) ? "text" : undefined),
  served: (contentType, url) => codeLanguage(fileNameOf(url)) !== undefined && takesType(contentType) && !contentType.includes("text/html"),
  fileKind: "text",
  file: (contentType, filename) => codeLanguage(filename) !== undefined && takesType(contentType),
  async readFile(input) {
    const name = input.file.filename ?? "code";
    return readCode(input, name, new Uint8Array(input.file.bytes));
  },
  async readLink(input) {
    const url = new URL(input.url);
    const response = await boundedFetch(input.url, input.fetch, {}, input.ctx.options.timeoutMs);
    const code = await readTextCapped(response, MAX_CODE_BYTES);
    if (code === undefined) return undefined;
    return readCode(input, fileNameOf(url) ?? "code", new TextEncoder().encode(code), input.url);
  },
};

function readCode(input: ReadInput, name: string, bytes: Uint8Array, url?: string): SourceEnvelope | undefined {
  const language = codeLanguage(name);
  if (!language || !looksLikeText(bytes)) return undefined;
  const code = new TextDecoder("utf-8").decode(bytes);
  if (!code.trim()) return undefined;
  const max = input.ctx.options.maxTextChars;
  const cut = code.length > max;
  const text = codeMarkdown(name, language, cut ? code.slice(0, max) : code);
  return readerEnvelope(
    { ...input, ...(url ? { url } : {}) },
    {
      text,
      title: name,
      excerpt: code.slice(0, 500),
      ...(url ? { canonicalURL: url } : {}),
      metadata: { extraction: "code", language, lines: String(code.split("\n").length) },
      accessLevel: cut ? "partial" : "full",
      depthCap: depthFor(text.length),
      ...gaps(cut && ["Only the start of this file was read; it is too long to read whole.", `Code cut at ${max} of ${code.length} characters`]),
    },
    "text",
  );
}
