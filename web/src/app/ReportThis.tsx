import { useContext, useState } from "react";
import { t } from "../strings";
import { Ctx } from "./context";
import { buildReport, reportBody, reportUrl } from "./report";
import { useUpdates } from "./updatesSource";

/**
 * "Report this" under an error: shows exactly what a report holds (the app's version, the operating system, the
 * agent and the error's code), then opens a new issue on GitHub filled in with it, in the person's own browser,
 * for them to send or not. Open Sourcebook sends nothing itself.
 */
export function ReportThis({ error }: { error: unknown }) {
  const app = useContext(Ctx);
  const { view } = useUpdates();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="mini report-this" type="button" onClick={() => setOpen(true)}>
        {t("reportThis.button")}
      </button>
    );
  const report = buildReport({ error, version: view?.version || import.meta.env.VITE_OSB_VERSION, providers: app?.providers });
  return (
    <div className="report-this-box">
      <p>{t("reportThis.whatGoes")}</p>
      <pre>{reportBody(report)}</pre>
      <p>{t("reportThis.nothingElse")}</p>
      <span className="acts">
        <a className="mini go" href={reportUrl(report)} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
          {t("reportThis.open")}
        </a>
        <button className="mini" type="button" onClick={() => setOpen(false)}>
          {t("reportThis.cancel")}
        </button>
      </span>
    </div>
  );
}
