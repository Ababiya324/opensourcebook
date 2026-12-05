import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { ViewerProps } from "./types";
import { looksNumeric, numericColumns, readTables } from "./tables";
import { t } from "../../strings";

/** The most rows drawn at once; a longer sheet says how many more there are. */
const MAX_ROWS = 1_000;

/**
 * A spreadsheet or CSV file as a table: its first row as the head, which
 * stays in view as the rows scroll, numbers right-aligned in even columns,
 * and one tab per sheet when it has more than one (the arrow keys move
 * between them). It is drawn from the text read from the file, so it shows
 * what the agent reads.
 */
export function TableViewer({ text, source }: ViewerProps) {
  const sheets = useMemo(() => readTables(text), [text]);
  const [picked, setPicked] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const at = Math.min(picked, sheets.length - 1);
  const sheet = sheets[at];
  const numbers = useMemo(() => (sheet ? numericColumns(sheet.rows.slice(1)) : []), [sheet]);
  if (!sheet) return null;
  const [head = [], ...body] = sheet.rows;
  const shown = body.slice(0, MAX_ROWS);
  const name = (i: number) => sheets[i]?.name || t("sourceViewer.sheet", { n: i + 1 });
  const move = (e: KeyboardEvent) => {
    const to = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? sheets.length - 1 : undefined;
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + sheets.length) % sheets.length;
    setPicked(next);
    tabs.current[next]?.focus();
  };
  return (
    <div className="vw-table">
      {sheets.length > 1 && (
        <div className="vw-sheets" role="tablist" aria-label={t("sourceViewer.sheets")} onKeyDown={move}>
          {sheets.map((_, i) => (
            <button key={i} ref={(el) => void (tabs.current[i] = el)} type="button" role="tab" aria-selected={i === at} tabIndex={i === at ? 0 : -1} onClick={() => setPicked(i)}>
              {name(i)}
            </button>
          ))}
        </div>
      )}
      <div className="vw-grid" role="region" aria-label={sheets.length > 1 ? name(at) : t("sourceViewer.tableOf", { title: source.title })} tabIndex={0}>
        <table>
          <thead>
            <tr>
              {head.map((cell, c) => (
                <th key={c} scope="col" className={numbers[c] ? "num" : undefined}>
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c} className={numbers[c] || looksNumeric(cell) ? "num" : undefined}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="vw-count">
        {t(body.length === 1 ? "sourceViewer.rowOne" : "sourceViewer.rowMany", { n: body.length })} · {t(head.length === 1 ? "sourceViewer.columnOne" : "sourceViewer.columnMany", { n: head.length })}
        {body.length > shown.length && <>{t("sourceViewer.firstShown", { n: shown.length })}</>}
      </p>
    </div>
  );
}
