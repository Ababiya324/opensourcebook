import { codeTokens, frontMatter } from "./noteParts";

test("a note's front matter is read as its properties, and the rest is its body", () => {
  const { props, body } = frontMatter("---\ncourse: Biology 101\nweek: 6\ntags: [rates, \"lab\"]\naliases:\n  - Decay\n  - Rate law\n---\n# Rates\n");
  expect(props).toEqual([
    { key: "course", value: "Biology 101" },
    { key: "week", value: "6" },
    { key: "tags", value: "rates, lab" },
    { key: "aliases", value: "Decay, Rate law" },
  ]);
  expect(body).toBe("# Rates\n");
});

test("text without front matter, or with a block that is not one, is all body", () => {
  expect(frontMatter("# Rates\n---\na: b\n---\n")).toEqual({ props: [], body: "# Rates\n---\na: b\n---\n" });
  expect(frontMatter("---\nnot a property line\n---\nRest")).toEqual({ props: [], body: "---\nnot a property line\n---\nRest" });
});

test("code is split into comments, strings, numbers and keywords, the rest plain", () => {
  const kinds = (code: string) => codeTokens(code).filter((t) => t.kind !== "plain").map((t) => [t.kind, t.text]);
  expect(kinds("# rate of change\ndef rate(k, c):\n    return -k * c  # outflow\nrate(0.3, 12)")).toEqual([
    ["comment", "# rate of change"],
    ["keyword", "def"],
    ["keyword", "return"],
    ["comment", "# outflow"],
    ["number", "0.3"],
    ["number", "12"],
  ]);
  expect(kinds('const s = "a // not a comment"; // one')).toEqual([
    ["keyword", "const"],
    ["string", '"a // not a comment"'],
    ["comment", "// one"],
  ]);
  // Every character is kept, in order.
  const code = "x--; a#b /* c */ 'q'";
  expect(codeTokens(code).map((t) => t.text).join("")).toBe(code);
});
