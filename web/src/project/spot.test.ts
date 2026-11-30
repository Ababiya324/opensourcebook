import { markSpan, readSpot, writeSpot } from "./spot";

test("a cited spot marks its quote when the quote is inside it, else the whole span", () => {
  const text = "Intro. A limit exists only when both one-sided limits agree. More.";
  expect(markSpan(text, { charStart: 7, charEnd: 61, quote: "Both one-sided limits agree" })).toEqual([32, 59]);
  expect(markSpan(text, { charStart: 7, charEnd: 61, quote: "not there" })).toEqual([7, 61]);
  expect(markSpan(text, { charStart: 900, charEnd: 950 })).toBeUndefined();
});

test("a cite's spot goes into the address and back: its span, quote, number, page and moment", () => {
  const params = new URLSearchParams("source=s1&at=1-2&page=9");
  writeSpot(params, { charStart: 7, charEnd: 61, page: 4, startMs: 83_000 }, "both sides", 2);
  expect(params.get("source")).toBe("s1");
  expect(readSpot(params)).toEqual({ charStart: 7, charEnd: 61, quote: "both sides", n: 2, page: 4, startMs: 83_000 });
  // A new cite drops what the last one left.
  writeSpot(params, { page: 3 });
  expect([...params.keys()]).toEqual(["source", "page"]);
});

test("a spot is read from its words alone, from a page or a moment alone, or not at all", () => {
  expect(readSpot(new URLSearchParams("quote=limits"))).toEqual({ charStart: 0, charEnd: Number.MAX_SAFE_INTEGER, quote: "limits" });
  const paged = readSpot(new URLSearchParams("page=4"))!;
  expect(paged).toEqual({ charStart: 0, charEnd: 0, page: 4 });
  // A page alone marks no words.
  expect(markSpan("Some text.", paged)).toBeUndefined();
  expect(readSpot(new URLSearchParams("ms=0"))).toEqual({ charStart: 0, charEnd: 0, startMs: 0 });
  expect(readSpot(new URLSearchParams("page=0&n=x"))).toBeUndefined();
  expect(readSpot(new URLSearchParams(""))).toBeUndefined();
});
