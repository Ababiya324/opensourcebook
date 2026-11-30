/** One sheet of a table source: its name when the file gave one, and its rows of cells. */
export interface Sheet {
  name?: string;
  rows: string[][];
}

/** The line a workbook's reading opens each sheet with (engine/src/extract/office.ts). */
const SHEET = /^Sheet: (.*)$/;
/** The line a CSV or TSV file's reading opens with, before its rows (engine/src/extract/plain.ts). */
const CSV_SUMMARY = /^Table with \d+ row\(s\) and \d+ column\(s\):.*\n+/;

/**
 * The tables in a table source's text: a workbook's sheets (each opened by
 * `Sheet: <name>`, its rows tab-separated), or a CSV or TSV file's one
 * table. Sheets with nothing in them are left out; text with no row of two
 * cells or more is not a table, and gives none.
 */
export function readTables(text: string): Sheet[] {
  // The registry asks on every draw of the reader, and the viewer asks again: a long sheet is read once.
  if (last?.text !== text) last = { text, sheets: read(text) };
  return last.sheets;
}

let last: { text: string; sheets: Sheet[] } | undefined;

function read(text: string): Sheet[] {
  const sheets = /^Sheet: /m.test(text) ? readWorkbook(text) : [{ rows: readDelimited(text.replace(CSV_SUMMARY, "")) }];
  const kept = sheets.filter((s) => s.rows.length > 0);
  return kept.some((s) => s.rows.some((r) => r.length > 1)) ? kept.map(padded) : [];
}

function readWorkbook(text: string): Sheet[] {
  const sheets: Sheet[] = [];
  let current: Sheet | undefined;
  for (const line of text.split(/\r?\n/)) {
    const name = SHEET.exec(line)?.[1]?.trim();
    if (name !== undefined) {
      current = { ...(name ? { name } : {}), rows: [] };
      sheets.push(current);
    } else if (current && line.trim()) {
      current.rows.push(line.split("\t"));
    }
  }
  return sheets;
}

/** CSV (quotes and all) or TSV: tabs when the start has tabs and no commas, as the engine reads it. */
export function readDelimited(text: string): string[][] {
  const head = text.slice(0, 2_000);
  const comma = !(head.includes("\t") && !head.includes(","));
  if (!comma) return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split("\t"));
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((v) => v.trim())) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += c;
  }
  endRow();
  return rows;
}

/** Every row as wide as the widest, so columns line up. */
function padded(sheet: Sheet): Sheet {
  const width = sheet.rows.reduce((w, r) => Math.max(w, r.length), 0);
  return { ...sheet, rows: sheet.rows.map((r) => (r.length < width ? [...r, ...Array<string>(width - r.length).fill("")] : r)) };
}

/** A cell that reads as a number (`1,204`, `-3.5`, `12%`, `$40`), drawn right-aligned. */
export function looksNumeric(cell: string): boolean {
  return /^[-+−]?[$€£]?\d[\d,]*(\.\d+)?%?$/.test(cell.trim());
}

/** Which columns hold numbers: those whose filled cells all read as numbers (`looksNumeric`), so their head lines up with them. */
export function numericColumns(rows: string[][]): boolean[] {
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  return Array.from({ length: width }, (_, c) => {
    const filled = rows.map((r) => r[c]?.trim() ?? "").filter(Boolean);
    return filled.length > 0 && filled.every(looksNumeric);
  });
}
