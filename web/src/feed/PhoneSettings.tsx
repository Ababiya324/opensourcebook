import { errorText, isApiError } from "../api/errors";
import { PrimaryButton } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { codeSrc, usePhone } from "./usePhone";
import "./phoneSettings.css";
import { t } from "../strings";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * Settings › Phone: "Open on your phone" turns on listening on the home
 * network (remembered by the launcher) and shows the same QR code as the
 * terminal; the paired devices are listed, each with Remove.
 */
export function PhoneSettings() {
  const { client, status, busy, error, act } = usePhone();
  const s = status.data;
  if (!s) {
    const offline = isApiError(status.error, "phone_unavailable");
    return (
      <div className="card phone">
        <p className="setnote">{status.loading ? t("phoneSettings.checking") : offline ? t("phoneSettings.offline") : errorText(status.error)}</p>
      </div>
    );
  }
  return (
    <div className="phone-wrap">
      <div className="card phone">
        {!s.on ? (
          <div className="phone-off">
            <p className="setnote">{t("phoneSettings.localOnly")}</p>
            <PrimaryButton icon="share" disabled={busy} onClick={() => void act(() => client.phoneOn())}>
              {t("phoneSettings.openOnPhone")}
            </PrimaryButton>
          </div>
        ) : (
          <div className="phone-on">
            {s.code ? (
              <figure className="phone-qr">
                <img src={codeSrc(s.code.svg)} alt={t("phoneSettings.qrAlt")} width={200} height={200} />
                <figcaption>
                  {t("phoneSettings.scan", { time: new Date(s.code.expiresAt).toLocaleTimeString(undefined, { timeStyle: "short" }) })}
                </figcaption>
              </figure>
            ) : (
              <p className="setnote phone-used">{t("phoneSettings.codeUsed")}</p>
            )}
            <div className="phone-side">
              <p className="phone-live">
                <span className="dot" aria-hidden="true" />
                {t("phoneSettings.listening")}
              </p>
              <p className="setnote">
                {t("phoneSettings.reachBefore")}<b>{s.address ?? t("phoneSettings.thisAddress")}</b>{t("phoneSettings.reachAfter")}
              </p>
              <div className="phone-acts">
                <button className="btn soft" type="button" disabled={busy} onClick={() => void act(() => client.phoneCode())}>
                  <Icon name="repeat" />
                  {t("phoneSettings.newCode")}
                </button>
                <button className="btn ghost" type="button" disabled={busy} onClick={() => void act(() => client.phoneOff())}>
                  {t("phoneSettings.stop")}
                </button>
              </div>
              <p className="phone-warn">{t("phoneSettings.warn")}</p>
            </div>
          </div>
        )}
      </div>
      <section className="card phone-devs" aria-label={t("phoneSettings.paired")}>
        <b>{t("phoneSettings.paired")}</b>
        {s.devices.length === 0 ? (
          <p className="setnote">{t("phoneSettings.none")}</p>
        ) : (
          <ul aria-label={t("phoneSettings.paired")}>
            {s.devices.map((d) => (
              <li key={d.id}>
                <span className="ab">
                  <b>{d.name}</b>
                  <small>
                    {t("phoneSettings.pairedAt", { paired: when(d.pairedAt), seen: when(d.lastSeenAt) })}
                  </small>
                </span>
                <button className="mini" type="button" disabled={busy} aria-label={t("phoneSettings.removeDevice", { name: d.name })} onClick={() => void act(() => client.unpairDevice(d.id))}>
                  {t("phoneSettings.remove")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {error !== undefined && <p className="setnote err">{errorText(error)}</p>}
    </div>
  );
}
