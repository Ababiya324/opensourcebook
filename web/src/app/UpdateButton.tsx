import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { errorText } from "../api/errors";
import { OutlineButton, PrimaryButton } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { useDismiss } from "../design/useDismiss";
import { updateShown, useUpdates } from "./updatesSource";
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
      <button type="button" className={`upd-btn${className ? ` ${className}` : ""}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className="upd-dot" aria-hidden="true" />
        {updating ? "Updating…" : "Update available"}
      </button>
      {open && <UpdateDialog onClose={() => setOpen(false)} />}
    </>
  );
}

/** What is new in the newer version, from its notes, with Update and restart. */
export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const { view, error, apply } = useUpdates();
  const [pressed, setPressed] = useState(false);
  const box = useDismiss<HTMLDivElement>(true, onClose);
  const latest = view?.latest;
  const updating = view?.state === "updating";
  const failed = view?.run?.state === "failed" ? view.run : undefined;

  async function go() {
    setPressed(true);
    try {
      await apply();
    } finally {
      setPressed(false);
    }
  }

  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="upd-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="upd-h">
          <h2 id={titleId}>{latest ? `Open Sourcebook ${latest.label}` : "Open Sourcebook"}</h2>
          <button type="button" className="ib" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {view && <p className="upd-note">You have {view.current}.</p>}
        {latest && latest.notes.length > 0 ? (
          <ul className="upd-notes" aria-label="What is new">
            {latest.notes.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        ) : (
          latest && <p className="upd-note">This version came without notes.</p>
        )}
        {latest?.link && (
          <a className="upd-link" href={latest.link} target="_blank" rel="noreferrer">
            Read all of what is new
          </a>
        )}
        {updating ? (
          <p className="upd-say" role="status">
            {view?.kind === "desktop" ? "Open Sourcebook closes and opens again with the new version." : "Updating. Open Sourcebook stops, updates and opens again by itself in a minute or two."}
          </p>
        ) : (
          <>
            {view?.blocked && <p className="upd-say">{view.blocked}</p>}
            {failed && (
              <p className="upd-say err" role="alert">
                The last update, {new Date(failed.at).toLocaleString()}, did not finish{failed.message ? `: ${failed.message}` : "."}
              </p>
            )}
            {error !== undefined && (
              <p className="upd-say err" role="alert">
                {errorText(error)}
              </p>
            )}
            <p className="upd-note">Open Sourcebook closes while it updates and opens again by itself. Your projects stay as they are.</p>
          </>
        )}
        <div className="upd-acts">
          <OutlineButton onClick={onClose}>{updating ? "Close" : "Later"}</OutlineButton>
          {!updating && (
            <PrimaryButton icon="retry" disabled={pressed || !view?.canUpdate} onClick={() => void go()}>
              {pressed ? "Starting…" : "Update and restart"}
            </PrimaryButton>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
