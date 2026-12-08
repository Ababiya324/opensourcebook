import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { errorText } from "../api/errors";
import { OutlineButton, PrimaryButton } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { useDismiss } from "../design/useDismiss";
import { splitReason, updateFailed, updateShown, useUpdates } from "./updatesSource";
import "./updates.css";
import { t } from "../strings";

/**
 * "Update available", at the top right of every screen once a newer version is out, the way most apps say so. It
 * opens what is new with Update and restart. Nothing shows while this copy is the newest, or on a paired phone.
 */
export function UpdateButton({ className }: { className?: string }) {
  const { view } = useUpdates();
  const [open, setOpen] = useState(false);
  if (!updateShown(view) && !updateFailed(view)) return null;
  const updating = view?.state === "updating";
  const failed = updateFailed(view);
  const label = updating ? t("updateDialog.updating") : failed ? t("updateDialog.updateFailed") : t("updateDialog.available");
  return (
    <>
      <button type="button" className={`upd-btn${updating ? " busy" : failed ? " fail" : ""}${className ? ` ${className}` : ""}`} aria-haspopup="dialog" title={label} onClick={() => setOpen(true)}>
        <span className={updating ? "upd-spin" : failed ? "upd-dot fail" : "upd-dot"} aria-hidden="true" />
        <span className="upd-label">{label}</span>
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
  const failedOnly = Boolean(failed && !latest && !updating && !blocked);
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
          {failed.message ? t("updateDialog.failedWith", { at: new Date(failed.at).toLocaleString(), message: failed.message }) : t("updateDialog.failed", { at: new Date(failed.at).toLocaleString() })}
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
          <span className={`upd-tile${failed && !updating ? " fail" : blocked ? " warn" : ""}`} aria-hidden="true">
            <Icon name={(failed && !updating) || blocked ? "alert" : "sparkle"} />
          </span>
          <div className="upd-ht">
            <h2 id={titleId}>{dialogTitle(latest?.label, Boolean(blocked), failedOnly)}</h2>
            {view && <p className="upd-sub">{t("updateDialog.youHave", { version: view.current })}</p>}
          </div>
          <button type="button" className="ib" aria-label={t("updateDialog.close")} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {blocked || failedOnly ? (
          <>
            {blocked && <Reason text={blocked} />}
            {alerts}
            <div className="upd-acts">
              {blocked && latest?.link && (
                <a className="upd-link upd-grow" href={latest.link} target="_blank" rel="noreferrer">
                  {t("updateDialog.seeNew")}
                  <Icon name="share" />
                </a>
              )}
              <OutlineButton className="upd-big" disabled={checking} onClick={() => void look()}>
                {checking ? t("updateDialog.checking") : t("updateDialog.checkAgain")}
              </OutlineButton>
              <button type="button" className="btn soft" onClick={onClose}>
                {t("updateDialog.close")}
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
                      {t("updateDialog.whatIsNew")}
                    </span>
                    <ul className="upd-notes" aria-label={t("updateDialog.whatIsNew")}>
                      {latest.notes.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="upd-sub">{t("updateDialog.noNotes")}</p>
                )}
                {latest.link && (
                  <a className="upd-link" href={latest.link} target="_blank" rel="noreferrer">
                    {t("updateDialog.everything")}
                    <Icon name="share" />
                  </a>
                )}
              </div>
            )}
            {updating ? (
              <p className="upd-calm" role="status">
                <span className="upd-spin" aria-hidden="true" />
                <span>{view?.kind === "desktop" ? t("updateDialog.desktopUpdating") : t("updateDialog.launcherUpdating")}</span>
              </p>
            ) : (
              <>
                {alerts}
                <p className="upd-calm">
                  <Icon name="check" />
                  <span>{t("updateDialog.closesWhile")}</span>
                </p>
              </>
            )}
            <div className="upd-acts">
              <OutlineButton className="upd-big" onClick={onClose}>
                {updating ? t("updateDialog.close") : t("updateDialog.later")}
              </OutlineButton>
              {!updating && (
                <PrimaryButton disabled={pressed || !view?.canUpdate} onClick={() => void go()}>
                  {pressed ? t("updateDialog.starting") : t("updateDialog.updateRestart")}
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

function dialogTitle(label: string | undefined, blocked: boolean, failedOnly: boolean): string {
  if (failedOnly) return t("updateDialog.titleFailed");
  if (!label) return t("updateDialog.titleBare");
  return blocked ? t("updateDialog.titleBlocked", { label }) : t("updateDialog.titleOut", { label });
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
