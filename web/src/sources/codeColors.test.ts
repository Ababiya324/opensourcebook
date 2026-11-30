import { expect, test } from "vitest";
import { codeTokens } from "./codeColors";
import { parseMarkdown } from "./mdBlocks";

const kinds = (code: string, lang: string) => codeTokens(code, lang).filter((t) => t.kind).map((t) => `${t.kind}:${t.text}`);

test("colours comments, strings, numbers and keywords by the block's language, and keeps the code exact", () => {
  const python = 'def area(r):\n    # pi, near enough\n    return 3.14 * r * r if r else None  # "zero"\n';
  expect(codeTokens(python, "python").map((t) => t.text).join("")).toBe(python);
  expect(kinds(python, "python")).toEqual(["keyword:def", "comment:# pi, near enough", "keyword:return", "number:3.14", "keyword:if", "keyword:else", "keyword:None", 'comment:# "zero"']);
  expect(kinds('const s = "a // b"; // note', "typescript")).toEqual(["keyword:const", 'string:"a // b"', "comment:// note"]);
  expect(kinds("SELECT name FROM people -- all", "sql")).toEqual(["keyword:SELECT", "keyword:FROM", "comment:-- all"]);
});

test("leaves text and output blocks plain", () => {
  expect(codeTokens("if 1 then 2", "output")).toEqual([{ text: "if 1 then 2" }]);
  expect(codeTokens("if 1 then 2", undefined)).toEqual([{ text: "if 1 then 2" }]);
});

test("a code block keeps its language, and a longer fence holds a shorter one", () => {
  const text = '# doc.py\n\n````python\ns = """\n```\ninside\n```\n"""\n````\n\nafter';
  const blocks = parseMarkdown(text);
  expect(blocks.map((b) => b.kind)).toEqual(["heading", "code", "paragraph"]);
  const code = blocks[1]!;
  expect(code.kind === "code" && code.lang).toBe("python");
  expect(code.kind === "code" && code.text).toBe('s = """\n```\ninside\n```\n"""');
});
