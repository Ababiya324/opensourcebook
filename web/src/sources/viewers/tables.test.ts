import { looksNumeric, readDelimited, readTables } from "./tables";

test("a CSV file's reading is one table: the engine's summary line left out, quoted cells kept whole", () => {
  const text = 'Table with 2 row(s) and 3 column(s): name, note, score\n\nname,note,score\nAda,"likes ""limits"", a lot",91\nBo,"two\nlines",78';
  expect(readTables(text)).toEqual([
    {
      rows: [
        ["name", "note", "score"],
        ["Ada", 'likes "limits", a lot', "91"],
        ["Bo", "two\nlines", "78"],
      ],
    },
  ]);
});

test("a TSV file splits on tabs, and short rows are padded so columns line up", () => {
  expect(readDelimited("a\tb\tc\n1\t2\n")).toEqual([["a", "b", "c"], ["1", "2"]]);
  expect(readTables("a\tb\tc\n1\t2")[0]!.rows).toEqual([["a", "b", "c"], ["1", "2", ""]]);
});

test("a workbook's reading is one table per sheet, by the names office.ts writes, and an empty sheet is left out", () => {
  const text = "Sheet: Budget\nItem\tCost\nBooks\t40\n\nSheet: Empty\n\nSheet: Plan\nWeek\tTopic\n1\tLimits";
  expect(readTables(text)).toEqual([
    { name: "Budget", rows: [["Item", "Cost"], ["Books", "40"]] },
    { name: "Plan", rows: [["Week", "Topic"], ["1", "Limits"]] },
  ]);
});

test("text with no row of two cells is not a table", () => {
  expect(readTables("Just a note.\nAnother line.")).toEqual([]);
  expect(readTables("")).toEqual([]);
});

test("numbers, sums and percentages read as numbers; words and dates do not", () => {
  for (const n of ["40", "-3.5", "1,204", "12%", "$40"]) expect(looksNumeric(n), n).toBe(true);
  for (const w of ["Books", "2026-11-30", "", "1 apple"]) expect(looksNumeric(w), w).toBe(false);
});
