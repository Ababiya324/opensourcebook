import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { errorText } from "../api/errors";
import { OutlineButton, PrimaryButton } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { useDismiss } from "../design/useDismiss";
import { splitReason, updateShown, useUpdates } from "./updatesSource";
import "./updates.css";

/**
 * "Update available", at the top right of every screen once a newer version is out, the way most apps say so. It
 * opens what is new with Update and restart. Nothing shows while this copy is the newest, or on a paired phone.
 */
export function UpdateButton({ className }: { className?: string }) {
  const { view } = useUpdates();
  const [open, setOpen] = useState(false);
  if (!updateShown(view)) return null;
  const updating = view?.state === "updating";
  return (
    <>
      <button type="button" className={`upd-btn${updating ? " busy" : ""}${className ? ` ${className}` : ""}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className={updating ? "upd-spin" : "upd-dot"} aria-hidden="true" />
        {updating ? "Updating…" : "Update available"}
      </button>
      {open && <UpdateDialog onClose={() => setOpen(false)} />}
    </>
  );
}

/** What is new in the newer version, from its notes, with Update and restart; or, when this copy cannot update, why. */
export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const { view, error, apply, check } = useUpdates();
  const [pressed, setPressed] = useState(false);
  const [asking, setAsking] = useState(false);
  const box = useDismiss<HTMLDivElement>(true, onClose);
  const latest = view?.latest;
  const updating = view?.state === "updating";
  const failed = view?.run?.state === "failed" ? view.run : undefined;
  // A copy that cannot take the update as it is says why instead, with no way round it.
  const blocked = !updating && view && !view.canUpdate && view.blocked ? view.blocked : undefined;
  const checking = asking || view?.state === "checking";

  async function go() {
    setPressed(true);
    try {
      await apply();
    } finally {
      setPressed(false);
    }
  }
  async function look() {
    setAsking(true);
    try {
      await check();
    } finally {
      setAsking(false);
    }
  }

  const alerts = (
    <>
      {failed && (
        <p className="upd-say" role="alert">
          The last update, {new Date(failed.at).toLocaleString()}, did not finish{failed.message ? `: ${failed.message}` : "."}
        </p>
      )}
      {error !== undefined && (
        <p className="upd-say" role="alert">
          {errorText(error)}
        </p>
      )}
    </>
  );

  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="upd-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="upd-h">
          <span className={`upd-tile${blocked ? " warn" : ""}`} aria-hidden="true">
            <Icon name={blocked ? "alert" : "sparkle"} />
          </span>
          <div className="upd-ht">
            <h2 id={titleId}>{dialogTitle(latest?.label, Boolean(blocked))}</h2>
            {view && <p className="upd-sub">You have {view.current}</p>}
          </div>
          <button type="button" className="ib" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {blocked ? (
          <>
            <Reason text={blocked} />
            {alerts}
            <div className="upd-acts">
              {latest?.link && (
                <a className="upd-link upd-grow" href={latest.link} target="_blank" rel="noreferrer">
                  See what is new
                  <Icon name="share" />
                </a>
              )}
              <OutlineButton className="upd-big" disabled={checking} onClick={() => void look()}>
                {checking ? "Checking…" : "Check again"}
              </OutlineButton>
              <button type="button" className="btn soft" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            {latest && (
              <div className="upd-new">
                {latest.notes.length > 0 ? (
                  <>
                    <span className="upd-lbl" aria-hidden="true">
                      What is new
                    </span>
                    <ul className="upd-notes" aria-label="What is new">
                      {latest.notes.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="upd-sub">This version came without notes.</p>
                )}
                {latest.link && (
                  <a className="upd-link" href={latest.link} target="_blank" rel="noreferrer">
                    Everything that changed
                    <Icon name="share" />
                  </a>
                )}
              </div>
            )}
            {updating ? (
              <p className="upd-calm" role="status">
                <span className="upd-spin" aria-hidden="true" />
                <span>{view?.kind === "desktop" ? "Open Sourcebook closes and opens again with the new version." : "Updating. Open Sourcebook stops, updates and opens again by itself in a minute or two."}</span>
              </p>
            ) : (
              <>
                {alerts}
                <p className="upd-calm">
                  <Icon name="check" />
                  <span>Open Sourcebook closes while it updates and opens again by itself. Your projects stay as they are.</span>
                </p>
              </>
            )}
            <div className="upd-acts">
              <OutlineButton className="upd-big" onClick={onClose}>
                {updating ? "Close" : "Later"}
              </OutlineButton>
              {!updating && (
                <PrimaryButton disabled={pressed || !view?.canUpdate} onClick={() => void go()}>
                  {pressed ? "Starting…" : "Update and restart"}
                </PrimaryButton>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function dialogTitle(label: string | undefined, blocked: boolean): string {
  if (!label) return "Open Sourcebook";
  return blocked ? `${label} is out, but this copy can't update itself` : `Open Sourcebook ${label} is out`;
}

/** Why this copy cannot update, in a bordered box with its first sentence as a short title. */
function Reason({ text }: { text: string }) {
  const { title, rest } = splitReason(text);
  return (
    <div className="upd-why">
      {title && <b>{title}</b>}
      {rest && <p>{rest}</p>}
    </div>
  );
}
