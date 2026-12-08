import { useId, useState, type ReactNode } from "react";
import { errorText } from "../../api/errors";
import type { UpdateView } from "../../api/types";
import { UpdateDialog } from "../../app/UpdateButton";
import { updateShown, useUpdates } from "../../app/updatesSource";
import { useApi } from "../../app/context";
import { useLoad } from "../../app/useLoad";
import { OutlineButton, PrimaryButton } from "../../design/Buttons";
import { Icon } from "../../design/Icon";
import { Switch } from "../../design/ui";
import { SectionHead } from "./SectionHead";
import { t } from "../../strings";

/** When the last look was, in a few words: "just now", "5 minutes ago", "3 hours ago", else the date. */
function checkedWhen(at: string, now = Date.now()): string {
  const ms = now - Date.parse(at);
  if (!Number.isFinite(ms) || ms < 60_000) return t("updatesSection.justNow");
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return t(minutes === 1 ? "updatesSection.minuteAgoOne" : "updatesSection.minuteAgoMany", { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t(hours === 1 ? "updatesSection.hourAgoOne" : "updatesSection.hourAgoMany", { n: hours });
  return t("updatesSection.onDate", { date: new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) });
}

/** The version as it reads, split into its number and the rest ("4c8528d of 2026-11-30"), for a quieter second part. */
function versionParts(view: UpdateView): { number: string; rest?: string } {
  if (!view.current.startsWith(view.version)) return { number: view.current };
  const rest = view.current
    .slice(view.version.length)
    .trim()
    .replace(/^\((.*)\)$/, "$1");
  return rest ? { number: view.version, rest } : { number: view.version };
}

/** The row under the version: what the last look found, with what can be done about it. */
function Found({ view, onOpen }: { view: UpdateView; onOpen: () => void }) {
  const { apply } = useUpdates();
  const [pressed, setPressed] = useState(false);
  const checked = view.checkedAt ? t("updatesSection.checked", { when: checkedWhen(view.checkedAt) }) : undefined;

  async function go() {
    setPressed(true);
    try {
      await apply();
    } finally {
      setPressed(false);
    }
  }

  if (view.state === "updating") {
    return (
      <Row tile={<span className="upd-spin" />} tone="wait" title={t("updatesSection.updating")}>
        {t("updatesSection.opensAgain")}
      </Row>
    );
  }
  if (updateShown(view) && view.latest) {
    const n = view.latest.notes.length;
    const sub = [checked, n > 0 ? t(n === 1 ? "updatesSection.changeOne" : "updatesSection.changeMany", { n }) : undefined].filter(Boolean).join(" · ");
    return (
      <Row
        tile={<Icon name="sparkle" />}
        title={t("updatesSection.isOut", { label: view.latest.label })}
        acts={
          <>
            <button type="button" className="upd-plain" aria-haspopup="dialog" onClick={onOpen}>
              {t("updatesSection.seeWhatsNew")}
            </button>
            {view.canUpdate && (
              <PrimaryButton disabled={pressed} onClick={() => void go()}>
                {pressed ? t("updatesSection.starting") : t("updatesSection.updateAndRestart")}
              </PrimaryButton>
            )}
          </>
        }
      >
        {sub || undefined}
      </Row>
    );
  }
  switch (view.state) {
    case "checking":
      return <Row tile={<span className="upd-spin" />} tone="wait" title={t("updatesSection.looking")} />;
    case "current":
      return (
        <Row tile={<Icon name="check" />} tone="ok" title={t("updatesSection.newest")}>
          {checked}
        </Row>
      );
    case "failed":
      return (
        <Row tile={<Icon name="alert" />} tone="warn" title={t("updatesSection.couldNotCheck")}>
          {view.message}
        </Row>
      );
    default:
      return view.message ? (
        <Row tile={<Icon name="alert" />} tone="warn">
          {view.message}
        </Row>
      ) : null;
  }
}

function Row({ tile, tone, title, children, acts }: { tile: ReactNode; tone?: "ok" | "warn" | "wait"; title?: string; children?: ReactNode; acts?: ReactNode }) {
  return (
    <div className="upd-row">
      <span className={`upd-tile${tone ? ` ${tone}` : ""}`} aria-hidden="true">
        {tile}
      </span>
      <div role="status">
        {title && <b>{title}</b>}
        {children && <p>{children}</p>}
      </div>
      {acts && <span className="upd-row-acts">{acts}</span>}
    </div>
  );
}

/** Check for updates automatically: on unless turned off; off, Open Sourcebook asks nothing by itself (Check for updates still looks). */
function AutoRow({ on, setAuto }: { on: boolean; setAuto: (on: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  async function flip(next: boolean) {
    setBusy(true);
    try {
      await setAuto(next);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="upd-row">
      <div>
        <b>{t("usageStats.autoCheck")}</b>
        <p>{t("usageStats.autoCheckAbout")}</p>
      </div>
      <span className="upd-row-acts">
        <Switch checked={on} disabled={busy} label={t("usageStats.autoCheck")} onChange={(next) => void flip(next)} />
      </span>
    </div>
  );
}

/** Share usage statistics: the same answer as setup's question and the one-time card. Off or not answered, nothing is sent. */
export function UsageRow() {
  const client = useApi();
  const setup = useLoad(() => client.setup(), [client]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const share = setup.data?.usage?.share;
  async function flip(next: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      setup.set(await client.setUsageSharing(next));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  if (!setup.data?.usage) return null;
  return (
    <div className="card upd-card">
      <div className="upd-row">
        <div>
          <b>{t("usageStats.setting")}</b>
          <p>{t("usageStats.body")}</p>
          {error !== undefined && (
            <p className="upd-alert" role="alert">
              {errorText(error)}
            </p>
          )}
        </div>
        <span className="upd-row-acts">
          <Switch checked={share === true} disabled={busy} label={t("usageStats.setting")} onChange={(next) => void flip(next)} />
        </span>
      </div>
    </div>
  );
}

/**
 * Settings › Updates: the version you have, Check for updates, and a newer one with what is new in it and Update and
 * restart. Open Sourcebook also looks by itself now and then and says so at the top right of every screen.
 */
export function UpdatesSection() {
  const heading = useId();
  const { view, error, here, check, setAuto } = useUpdates();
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

  const version = view && versionParts(view);
  return (
    <section className="sx-sec" aria-labelledby={heading}>
      <SectionHead id={heading} title={t("settings.updates")}>
        {t("updatesSection.lead")}
      </SectionHead>
      <div className="card upd-card">
        <section className="upd-row" aria-label={t("updatesSection.thisCopy")}>
          <div>
            <span className="upd-lbl">{t("updatesSection.thisCopy")}</span>
            {!here ? (
              <p>{t("updatesSection.onlyHere")}</p>
            ) : !view || !version ? (
              <p>{error !== undefined ? errorText(error) : "…"}</p>
            ) : (
              <b className="upd-ver">
                {version.number}
                {version.rest && <code>{version.rest}</code>}
              </b>
            )}
          </div>
          {canLook && (
            <OutlineButton className="upd-big" disabled={asking || view.state === "checking" || view.state === "updating"} onClick={() => void look()}>
              {view.state === "checking" ? t("updatesSection.checking") : t("updatesSection.checkForUpdates")}
            </OutlineButton>
          )}
        </section>
        {here && view && (
          <>
            <div className="upd-rule" aria-hidden="true" />
            <Found view={view} onOpen={() => setOpened(true)} />
            {view.run?.state === "failed" && (
              <p className="upd-alert" role="alert">
                {view.run.message ? t("updatesSection.lastFailedWith", { date: new Date(view.run.at).toLocaleString(), message: view.run.message }) : t("updatesSection.lastFailed", { date: new Date(view.run.at).toLocaleString() })}
              </p>
            )}
            {error !== undefined && (
              <p className="upd-alert" role="alert">
                {errorText(error)}
              </p>
            )}
          </>
        )}
        {here && canLook && setAuto && typeof view.auto === "boolean" && (
          <>
            <div className="upd-rule" aria-hidden="true" />
            <AutoRow on={view.auto} setAuto={setAuto} />
          </>
        )}
      </div>
      <UsageRow />
      {opened && <UpdateDialog onClose={() => setOpened(false)} />}
    </section>
  );
}
