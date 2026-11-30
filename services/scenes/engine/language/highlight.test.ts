import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, Resolved, Scene, Theme } from "../core/types.ts";
import { themeFrom, styleNames } from "../render/theme.ts";
import { contrast } from "../style/color.ts";
import { build, formatProblems } from "./build.ts";
import { highlight, languageName, LANGUAGES, tokenPaints, type TokenKind } from "./highlight.ts";

const kinds = (lines: string[], lang: string) => highlight(lines, lang).map((l) => l.filter((t) => t.text.trim()).map((t) => `${t.kind}:${t.text.trim()}`));
const has = (lines: string[], lang: string, ...want: string[]) => {
  const got = kinds(lines, lang).flat();
  for (const w of want) assert.ok(got.includes(w), `${lang}: ${w} in ${got.join("  ")}`);
};

test("each language's keywords, strings, numbers, comments, functions and types are told apart", () => {
  has(["def area(r):  # circle", "    return 3.14 * r ** 2", "@cache", 'print(f"r={r}", None)'], "python", "keyword:def", "function:area", "comment:# circle", "keyword:return", "number:3.14", "function:@cache", 'string:f"r={r}"', "constant:None", "function:print");
  has(["const xs: number[] = [1, 2]", "let s = `a ${b}`", "xs.map((x) => x * 2) // twice"], "ts", "keyword:const", "type:number", "number:1", "keyword:let", "string:`a ${b}`", "function:map", "comment:// twice");
  has(["#include <stdio.h>", "int main(void) {", '  printf("%d\\n", 0x1F);', "}"], "c", "keyword:#include", "string:<stdio.h>", "type:int", "function:main", "function:printf", 'string:"%d\\n"', "number:0x1F");
  has(["std::vector<int> v; v.push_back(nullptr);"], "c++", "type:std", "type:vector", "function:push_back", "constant:nullptr");
  has(["public static void main(String[] args) { System.out.println(MAX); }"], "java", "keyword:public", "type:String", "constant:System", "function:println", "constant:MAX");
  has(['fn main() { let v: Vec<i32> = vec![1]; println!("{}", v.len()); }'], "rust", "keyword:fn", "type:Vec", "type:i32", "function:vec", "function:println", "function:len");
  has(['func add(a int) error { return nil } // go', 'x := `raw`'], "go", "keyword:func", "function:add", "type:int", "type:error", "constant:nil", "comment:// go", "string:`raw`");
  has(["select name, count(*) FROM users WHERE age >= 18 -- adults", "AND city = 'Oslo';"], "sql", "keyword:select", "keyword:FROM", "number:18", "comment:-- adults", "string:'Oslo'");
  has(['for f in *.txt; do', '  echo "$f" ${HOME} --force # note', "done"], "bash", "keyword:for", "keyword:do", "string:\"$f\"", "constant:${HOME}", "attr:--force", "comment:# note");
  has(['<a href="/x" target=_blank>Go &amp; see</a>', "<!-- end -->"], "html", "tag:a", "attr:href", 'string:"/x"', "attr:target", "comment:<!-- end -->");
  has([".card:hover {", "  color: #ff0; margin: 0 auto;", "}", "@media print { p { color: red; } }"], "css", "tag:.card", "attr:color", "number:#ff0", "attr:margin", "constant:auto", "keyword:@media", "constant:red");
  has(['{"name": "Ann", "n": 3, "ok": true, "x": null}'], "json", 'attr:"name"', 'string:"Ann"', "number:3", "constant:true", "constant:null");
  has(["repeat until done: total = total + 1 # count"], "other", "comment:# count", "number:1");
});

test("comments and long strings carry over lines, and every character is kept in order", () => {
  const py = ['x = """first', "second", 'third""" + y'];
  const t = highlight(py, "python");
  assert.equal(t[1]![0]!.kind, "string");
  assert.deepEqual(t[2]!.map((x) => x.kind).filter((k, i) => t[2]![i]!.text.trim()), ["string", "punct", "plain"]);
  const c = highlight(["a /* one", "two */ b"], "c");
  assert.equal(c[1]![0]!.kind, "comment");
  assert.equal(c[1]!.at(-1)!.text.trim(), "b");
  for (const [lines, lang] of [[py, "python"], [["if (a < b) { return 'x'; }"], "js"], ['<p class="a">hi</p>'.split("\n"), "html"]] as [string[], string][]) {
    highlight(lines, lang).forEach((toks, i) => assert.equal(toks.map((x) => x.text).join(""), lines[i]));
  }
});

test("names and aliases resolve, and a name it does not know says what it knows", () => {
  for (const name of ["py", "TypeScript", "c++", "c#", "rs", "sh", "golang", "xml", "postgres"]) assert.ok(languageName(name), name);
  assert.equal(languageName("cobolx"), undefined);
  assert.throws(() => highlight(["x"], "cobolx"), /lang=cobolx is not a language.*python.*lang=other/);
  assert.ok(LANGUAGES.includes("python") && LANGUAGES.includes("other"));
});

const offered = styleNames().filter((n) => JSON.parse(readFileSync(new URL(`../../styles/${n}.json`, import.meta.url), "utf8")).offered !== false);

test("token colors come from each offered style's own palette and read on its page", () => {
  assert.ok(offered.length >= 2);
  const all: TokenKind[] = ["plain", "keyword", "type", "function", "string", "number", "constant", "comment", "punct", "tag", "attr"];
  for (const name of offered) {
    const theme = themeFrom(name);
    const paints = tokenPaints(theme, "paper", undefined);
    const page = theme.colors.paper!;
    for (const k of all) assert.ok(contrast(paints[k].color, page) >= (k === "comment" ? 3 : 4.5), `${name} ${k} ${paints[k].color} on ${page}`);
    // Keywords and strings stand apart from the plain words and from each other.
    assert.notEqual(paints.keyword.color, paints.plain.color, name);
    assert.notEqual(paints.string.color, paints.plain.color, name);
    assert.notEqual(paints.string.color, paints.keyword.color, name);
  }
  // Another palette, other colors: nothing is fixed to one style.
  const a = tokenPaints({ colors: { ink: "#111111", accent: "#cc0000", paper: "#ffffff", highlight: "#0066cc" } } as unknown as Theme, "paper", undefined);
  const b = tokenPaints({ colors: { ink: "#eeeeee", accent: "#ffcc00", paper: "#101010", highlight: "#66ddff" } } as unknown as Theme, "paper", undefined);
  assert.equal(a.keyword.color, "#cc0000");
  assert.equal(b.keyword.color, "#ffcc00");
  assert.notEqual(a.string.color, b.string.color);
});

const words = Array.from({ length: 60 }, (_, i) => ({ start: i * 0.5 }));
const ctx: CompileContext = { fps: 30, width: 1080, height: 1920, frames: 600, words, theme: { colors: { ink: "#111111", accent: "#cc0000", paper: "#ffffff", highlight: "#0055aa" }, fonts: { title: "a", body: "b", mono: "m" }, moveFrames: 10, ease: "linear" } };
const find = (list: Resolved[], id: string): Resolved | undefined => {
  for (const r of list) {
    if (r.id === id) return r;
    const hit = find(r.children, id);
    if (hit) return hit;
  }
};
const at = (s: Scene, f: number, id: string) => find(evaluate(s, f), id)!;

test("a code block with lang= draws each line as its colored words, lined up as the code is", async () => {
  const r = await build(`@0\ncode c lang=python\n  | def area(r):\n  |     return 3.14 * r\n@2 keep\nlight c.2\n`, { ctx });
  assert.deepEqual(r.problems, [], formatProblems(r.problems));
  const s = r.scene!;
  const line1 = at(s, 0, "c.1");
  assert.equal(line1.kind, "group");
  const def = at(s, 0, "c.1.1");
  assert.equal(def.props.text, "def");
  assert.equal(def.props.color, "#cc0000");
  const fn = at(s, 0, "c.1.2");
  assert.equal(fn.props.text, "area");
  assert.ok((fn.props.x as number) > (def.props.x as number), "words sit after the ones before them");
  // The indented line starts further in, and its number is colored apart from its keyword.
  const ret = at(s, 0, "c.2.1");
  assert.equal(ret.props.text, "return");
  assert.ok((ret.props.x as number) > 0);
  const num = [1, 2, 3, 4, 5].map((k) => find(evaluate(s, 0), `c.2.${k}`)).find((x) => x?.props.text === "3.14")!;
  assert.ok(num, "the number is its own word");
  assert.notEqual(num.props.color, "#cc0000");
  assert.notEqual(num.props.color, "#111111");
  // Lighting a line lights its words.
  assert.equal(at(s, 40, "c.2.1").props.weight, 700);
  assert.notEqual(at(s, 40, "c.2.1").props.color, at(s, 0, "c.2.1").props.color);
  assert.equal(at(s, 40, "c.1.1").props.color, "#cc0000", "the other line keeps its colors");
});

test("a code block without lang= is drawn as before, and a lang it does not know is a problem", async () => {
  const r = await build(`@0\ncode c\n  | x = 1\n`, { ctx });
  assert.deepEqual(r.problems, []);
  assert.equal(at(r.scene!, 0, "c.1").kind, "text");
  const bad = await build(`@0\ncode c lang=klingon\n  | x = 1\n`, { ctx });
  assert.match(formatProblems(bad.problems), /lang=klingon is not a language code is colored in/);
});

test("colored code builds in every offered style without a problem", async () => {
  for (const name of offered) {
    const r = await build(`@0\ncode c lang=js\n  | // add them up\n  | let total = sum(xs, 0)\n  | log("total", total)\n`, { ctx: { ...ctx, theme: themeFrom(name) } });
    assert.deepEqual(r.problems, [], `${name}: ${formatProblems(r.problems)}`);
  }
});
