import { useId, useState } from "react";
import { errorText } from "../../api/errors";
import type { UpdateView } from "../../api/types";
import { UpdateDialog } from "../../app/UpdateButton";
import { updateShown, useUpdates } from "../../app/updatesSource";
import { SectionHead } from "./SectionHead";

/** What the last look found, in one line. */
function said(view: UpdateView): string | undefined {
  const when = view.checkedAt ? ` Checked ${new Date(view.checkedAt).toLocaleString()}.` : "";
  switch (view.state) {
    case "checking":
      return "Looking for a newer version…";
    case "current":
      return `You have the newest version.${when}`;
    case "available":
      return view.latest ? `Open Sourcebook ${view.latest.label} is out.${when}` : undefined;
    case "updating":
      return "Updating. Open Sourcebook opens again by itself when it is done.";
    case "failed":
      return view.message ? `Could not check: ${view.message}` : "Could not check.";
    default:
      return view.message;
  }
}

/**
 * Settings › Updates: the version you have, Check for updates, and a newer one with what is new in it and Update and
 * restart. Open Sourcebook also looks by itself now and then and says so at the top right of every screen.
 */
export function UpdatesSection() {
  const heading = useId();
  const { view, error, here, check } = useUpdates();
  const [opened, setOpened] = useState(false);
  const [asking, setAsking] = useState(false);
  // Only a clone, the one-line install and the desktop app look for a newer version; another copy says why it cannot.
  const canLook = view && (view.kind === "clone" || view.kind === "install" || view.kind === "desktop") && !(view.kind === "desktop" && view.state === "idle" && view.message);

  async function look() {
    setAsking(true);
    try {
      await check();
    } finally {
      setAsking(false);
    }
  }

  return (
    <section className="sx-sec" aria-labelledby={heading}>
      <SectionHead id={heading} title="Updates">
        Open Sourcebook looks for a newer version by itself and says so at the top right of every screen.
      </SectionHead>
      <div className="card sx-rows">
        <section className="sx-arow" aria-label="This version">
          <b>Version</b>
          {!here ? (
            <p>Only in the browser on the computer Open Sourcebook runs on.</p>
          ) : !view ? (
            <p>{error !== undefined ? errorText(error) : "…"}</p>
          ) : (
            <>
              <p>
                You have <b>{view.current}</b>.
              </p>
              {said(view) && <p role="status">{said(view)}</p>}
              {view.run?.state === "failed" && (
                <p role="alert">
                  The last update, {new Date(view.run.at).toLocaleString()}, did not finish{view.run.message ? `: ${view.run.message}` : "."}
                </p>
              )}
              {error !== undefined && <p role="alert">{errorText(error)}</p>}
              <span className="fl-acts">
                {canLook && (
                  <button className="btn ghost" type="button" disabled={asking || view.state === "checking" || view.state === "updating"} onClick={() => void look()}>
                    {view.state === "checking" ? "Checking…" : "Check for updates"}
                  </button>
                )}
                {updateShown(view) && (
                  <button className="btn solid" type="button" onClick={() => setOpened(true)}>
                    {view.state === "updating" ? "Updating…" : "See what is new"}
                  </button>
                )}
              </span>
            </>
          )}
        </section>
      </div>
      {opened && <UpdateDialog onClose={() => setOpened(false)} />}
    </section>
  );
}
