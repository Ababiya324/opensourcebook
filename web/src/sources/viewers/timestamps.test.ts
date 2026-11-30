import { findTimes, formatTime, parseTime } from "./timestamps";

test("a time reads as seconds from m:ss or h:mm:ss, and a minute or second past 59 is not a time", () => {
  expect(parseTime("01:23")).toBe(83);
  expect(parseTime("1:02:03")).toBe(3723);
  expect(parseTime("0:05")).toBe(5);
  expect(parseTime("1:75")).toBeUndefined();
  expect(parseTime("1:60:00")).toBeUndefined();
  expect(parseTime("12")).toBeUndefined();
  expect(formatTime(83)).toBe("1:23");
  expect(formatTime(3723)).toBe("1:02:03");
});

test("a transcript's times are found in brackets anywhere and bare at a line's start, never inside a sentence", () => {
  const text = "[00:00] Welcome.\n01:23 Limits, first.\nWe met at 10:30 for this.\nSee (1:02:03) for the proof. [9:99] is no time.";
  const found = findTimes(text).map((m) => ({ said: text.slice(m.start, m.end), seconds: m.seconds }));
  expect(found).toEqual([
    { said: "[00:00]", seconds: 0 },
    { said: "01:23", seconds: 83 },
    { said: "(1:02:03)", seconds: 3723 },
  ]);
});

test("a subtitle file's cue times count, and a bare time after indentation covers only its digits", () => {
  const text = "  00:01:05.000 --> 00:01:07.000\nThe derivative.";
  const [first] = findTimes(text);
  expect(first).toEqual({ start: 2, end: 10, seconds: 65 });
});
