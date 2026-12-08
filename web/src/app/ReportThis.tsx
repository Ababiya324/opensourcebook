import { useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "../design/Icon";
import { t } from "../strings";
import { Ctx } from "./context";
import { buildReport, reportBody, reportUrl } from "./report";
import { useUpdates } from "./updatesSource";

/**
 * "Report this" beside an error's words (`children`): shows exactly what a report holds (the app's version, the
 * operating system, the agent and the error's code) in a plain panel under the error, then opens a new issue on GitHub
 * filled in with it, in the person's own browser, for them to send or not. Open Sourcebook sends nothing itself.
 */
export function ReportThis({ error, children }: { error: unknown; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const button = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    button.current?.focus();
  }
  return (
    <>
      <div className="report-this-line">
        {children}
        <button ref={button} className="report-this" type="button" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={() => setOpen((v) => !v)}>
          {t("reportThis.button")}
        </button>
      </div>
      {open && <ReportPanel id={panel} error={error} onClose={close} />}
    </>
  );
}

function ReportPanel({ id, error, onClose }: { id: string; error: unknown; onClose: () => void }) {
  const app = useContext(Ctx);
  const { view } = useUpdates();
  const go = useRef<HTMLAnchorElement>(null);
  useEffect(() => go.current?.focus(), []);
  const report = buildReport({ error, version: view?.version || import.meta.env.VITE_OSB_VERSION, providers: app?.providers });
  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    onClose();
  }
  return (
    <div className="report-this-box" id={id} role="group" aria-label={t("reportThis.button")} onKeyDown={onKey}>
      <p>{t("reportThis.whatGoes")}</p>
      <pre>{reportBody(report)}</pre>
      <p className="report-this-note">{t("reportThis.nothingElse")}</p>
      <span className="acts">
        <button className="btn ghost" type="button" onClick={onClose}>
          {t("reportThis.cancel")}
        </button>
        <a ref={go} className="btn" href={reportUrl(report)} target="_blank" rel="noopener noreferrer" onClick={onClose}>
          {t("reportThis.open")}
          <Icon name="share" />
        </a>
      </span>
    </div>
  );
}
