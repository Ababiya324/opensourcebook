import { useMemo, useState } from "react";
import type { ViewerProps } from "./types";
import { looksNumeric, readTables } from "./tables";

/** The most rows drawn at once; a longer sheet says how many more there are. */
const MAX_ROWS = 1_000;

/**
 * A spreadsheet or CSV file as a table: its first row as the head, one tab
 * per sheet when it has more than one. It is drawn from the text read from
 * the file, so it shows what the agent reads.
 */
export function TableViewer({ text, source }: ViewerProps) {
  const sheets = useMemo(() => readTables(text), [text]);
  const [picked, setPicked] = useState(0);
  const at = Math.min(picked, sheets.length - 1);
  const sheet = sheets[at];
  if (!sheet) return null;
  const [head = [], ...body] = sheet.rows;
  const shown = body.slice(0, MAX_ROWS);
  const name = (i: number) => sheets[i]?.name || `Sheet ${i + 1}`;
  return (
    <div className="vw-table">
      {sheets.length > 1 && (
        <div className="vw-sheets" role="tablist" aria-label="Sheets">
          {sheets.map((_, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === at} onClick={() => setPicked(i)}>
              {name(i)}
            </button>
          ))}
        </div>
      )}
      <div className="vw-grid" role="region" aria-label={sheets.length > 1 ? name(at) : `${source.title}, table`} tabIndex={0}>
        <table>
          <thead>
            <tr>
              {head.map((cell, c) => (
                <th key={c} scope="col">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c} className={looksNumeric(cell) ? "num" : undefined}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="vw-count">
        {body.length} row{body.length === 1 ? "" : "s"} · {head.length} column{head.length === 1 ? "" : "s"}
        {body.length > shown.length && <> · the first {shown.length} shown; Text has the rest</>}
      </p>
    </div>
  );
}
