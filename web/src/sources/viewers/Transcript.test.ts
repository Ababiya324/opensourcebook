import { findTimes } from "./timestamps";
import { lineAt, transcriptLines } from "./Transcript";

test("a transcript is one line per time, its words without the time and the marks after it", () => {
  const text = "Intro words\n[00:05] - First line.\n01:10 | Second line.\n";
  const lines = transcriptLines(text, findTimes(text));
  expect(lines.map((l) => [l.seconds, text.slice(l.start, l.end)])).toEqual([
    [undefined, "Intro words"],
    [5, "First line."],
    [70, "Second line."],
  ]);
});

test("the line being said is the last whose time has come", () => {
  const text = "0:00 a\n0:30 b\n1:00 c";
  const lines = transcriptLines(text, findTimes(text));
  expect(lineAt(lines, undefined)).toBe(-1);
  expect(lineAt(lines, 0)).toBe(0);
  expect(lineAt(lines, 45)).toBe(1);
  expect(lineAt(lines, 600)).toBe(2);
});
