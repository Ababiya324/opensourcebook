import { useId, useState, type ReactNode } from "react";
import { errorText } from "../../api/errors";
import type { UpdateView } from "../../api/types";
import { UpdateDialog } from "../../app/UpdateButton";
import { updateShown, useUpdates } from "../../app/updatesSource";
import { OutlineButton, PrimaryButton } from "../../design/Buttons";
import { Icon } from "../../design/Icon";
import { SectionHead } from "./SectionHead";

/** When the last look was, in a few words: "just now", "5 minutes ago", "3 hours ago", else the date. */
function checkedWhen(at: string, now = Date.now()): string {
  const ms = now - Date.parse(at);
  if (!Number.isFinite(ms) || ms < 60_000) return "just now";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `on ${new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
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
  const checked = view.checkedAt ? `Checked ${checkedWhen(view.checkedAt)}` : undefined;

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
      <Row tile={<span className="upd-spin" />} tone="wait" title="Updating…">
        Open Sourcebook opens again by itself when it is done.
      </Row>
    );
  }
  if (updateShown(view) && view.latest) {
    const n = view.latest.notes.length;
    const sub = [checked, n > 0 ? `${n} change${n === 1 ? "" : "s"}` : undefined].filter(Boolean).join(" · ");
    return (
      <Row
        tile={<Icon name="sparkle" />}
        title={`${view.latest.label} is out`}
        acts={
          <>
            <button type="button" className="upd-plain" aria-haspopup="dialog" onClick={onOpen}>
              See what is new
            </button>
            {view.canUpdate && (
              <PrimaryButton disabled={pressed} onClick={() => void go()}>
                {pressed ? "Starting…" : "Update and restart"}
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
      return <Row tile={<span className="upd-spin" />} tone="wait" title="Looking for a newer version…" />;
    case "current":
      return (
        <Row tile={<Icon name="check" />} tone="ok" title="You have the newest version">
          {checked}
        </Row>
      );
    case "failed":
      return (
        <Row tile={<Icon name="alert" />} tone="warn" title="Could not check">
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

  const version = view && versionParts(view);
  return (
    <section className="sx-sec" aria-labelledby={heading}>
      <SectionHead id={heading} title="Updates">
        Open Sourcebook looks for a newer version by itself and says so at the top right of every screen. You choose when to install it.
      </SectionHead>
      <div className="card upd-card">
        <section className="upd-row" aria-label="This copy">
          <div>
            <span className="upd-lbl">This copy</span>
            {!here ? (
              <p>Only in the browser on the computer Open Sourcebook runs on.</p>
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
              {view.state === "checking" ? "Checking…" : "Check for updates"}
            </OutlineButton>
          )}
        </section>
        {here && view && (
          <>
            <div className="upd-rule" aria-hidden="true" />
            <Found view={view} onOpen={() => setOpened(true)} />
            {view.run?.state === "failed" && (
              <p className="upd-alert" role="alert">
                The last update, {new Date(view.run.at).toLocaleString()}, did not finish{view.run.message ? `: ${view.run.message}` : "."}
              </p>
            )}
            {error !== undefined && (
              <p className="upd-alert" role="alert">
                {errorText(error)}
              </p>
            )}
          </>
        )}
      </div>
      {opened && <UpdateDialog onClose={() => setOpened(false)} />}
    </section>
  );
}
