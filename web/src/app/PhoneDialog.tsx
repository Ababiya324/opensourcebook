import { useId } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { errorText, isApiError } from "../api/errors";
import { codeSrc, usePhone } from "../feed/usePhone";
import { OutlineButton, PrimaryButton } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { useDismiss } from "../design/useDismiss";
import "./phoneDialog.css";
import { t } from "../strings";

/**
 * "Open on your phone", from its icon at the top right of every top-level page:
 * the real pairing code, three steps, and what to know (the code works once;
 * plain HTTP on the home network). Turning listening on is the person's own
 * click here, never a side effect of opening the dialog.
 */
export function PhoneDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const { client, status, busy, error, act } = usePhone();
  const box = useDismiss<HTMLDivElement>(true, onClose);
  const s = status.data;
  const offline = isApiError(status.error, "phone_unavailable");
  const paired = s?.devices.length ?? 0;
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="pd" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="pd-h">
          <h2 id={titleId}>{t("phoneDialog.title")}</h2>
          <button type="button" className="ib" aria-label={t("phoneDialog.close")} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {!s ? (
          <p className="pd-note">
            {status.loading ? t("phoneDialog.checking") : offline ? t("phoneDialog.needsLauncher") : errorText(status.error)}
          </p>
        ) : !s.on ? (
          <div className="pd-off">
            <p className="pd-note">{t("phoneDialog.listensHere")}</p>
            <PrimaryButton disabled={busy} icon="share" onClick={() => void act(() => client.phoneOn())}>
              {t("phoneDialog.title")}
            </PrimaryButton>
          </div>
        ) : (
          <>
            <div className="pd-main">
              {s.code ? (
                <img className="pd-qr" src={codeSrc(s.code.svg)} alt={t("phoneDialog.qrAlt")} width={200} height={200} />
              ) : (
                <p className="pd-qr none">{t("phoneDialog.codeGone")}</p>
              )}
              <div className="pd-side">
                <ol>
                  <li>{t("phoneDialog.step1")}</li>
                  <li>{t("phoneDialog.step2")}</li>
                  <li>{t("phoneDialog.step3")}</li>
                </ol>
                <p className="pd-note">
                  {s.code ? `${t("phoneDialog.codeOnce", { time: new Date(s.code.expiresAt).toLocaleTimeString(undefined, { timeStyle: "short" }) })} ` : ""}
                  {t("phoneDialog.pairsOnce")}
                </p>
                <div className="pd-acts">
                  <OutlineButton className="soft" disabled={busy} onClick={() => void act(() => client.phoneCode())}>
                    {t("phoneDialog.newCode")}
                  </OutlineButton>
                  <OutlineButton disabled={busy} onClick={() => void act(() => client.phoneOff())}>
                    {t("phoneDialog.stopListening")}
                  </OutlineButton>
                </div>
              </div>
            </div>
            <p className="pd-warn">{t("phoneDialog.plainHttp")}</p>
          </>
        )}
        {error !== undefined && (
          <p className="pd-note err" role="alert">
            {errorText(error)}
          </p>
        )}
        {s && (
          <div className="pd-foot">
            <span>{paired === 0 ? t("phoneDialog.pairedNone") : paired === 1 ? t("phoneDialog.pairedOne") : t("phoneDialog.pairedMany", { n: paired })}</span>
            <Link to="/settings#phone" onClick={onClose}>
              {t("phoneDialog.settingsLink")}
            </Link>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
