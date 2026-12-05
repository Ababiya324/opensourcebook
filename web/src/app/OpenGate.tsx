import { useEffect, useState, type ReactNode } from "react";
import { t } from "../strings";

type Seen =
  | { state: "asking" }
  | { state: "in" }
  | { state: "out"; reason: "not_opened" | "not_set_up"; message: string; earlier: boolean; canReopen: boolean };

type Reopen = { state: "idle" } | { state: "asking" } | { state: "opened" } | { state: "failed"; message: string };

/** How to open Open Sourcebook without a terminal, on this computer's system: its shortcut. */
function shortcutWords(): string {
  const platform = typeof navigator === "undefined" ? "" : `${navigator.platform} ${navigator.userAgent}`;
  if (/Win/i.test(platform)) return t("openGate.shortcutWindows");
  if (/Mac/i.test(platform)) return t("openGate.shortcutMac");
  return t("openGate.shortcutOther");
}

/**
 * The app, once the proxy has let this browser in (web/worker/proxy.ts). A browser Open Sourcebook did not let in sees
 * one plain page instead of screens that cannot load. A tab let in by an earlier run (Open Sourcebook was stopped and
 * started again while it stayed open) is told that Open Sourcebook is running and this tab only needs letting in
 * again, with a button that asks the launcher to open a fresh page; then, for anyone, the shortcut first and the
 * command second. When it was not started by the launcher at all, the page shows what the proxy says instead.
 * Anything else (no answer at all) shows the app, whose screens say the server is not reachable.
 */
export function OpenGate({ children, fetchImpl }: { children: ReactNode; fetchImpl?: typeof fetch }) {
  const [seen, setSeen] = useState<Seen>({ state: "asking" });
  const [reopen, setReopen] = useState<Reopen>({ state: "idle" });
  const f = fetchImpl ?? globalThis.fetch;
  useEffect(() => {
    let live = true;
    f("/api/session", { credentials: "same-origin", cache: "no-store" })
      .then(async (r) => {
        if (r.ok) return { state: "in" } as const;
        const body = (await r.json().catch(() => ({}))) as { error?: string; message?: string; earlier?: boolean; canReopen?: boolean };
        if (body.error === "not_opened" || body.error === "not_set_up") return { state: "out", reason: body.error, message: body.message ?? "", earlier: body.earlier === true, canReopen: body.canReopen === true } as const;
        return { state: "in" } as const;
      })
      .catch(() => ({ state: "in" }) as const)
      .then((next) => live && setSeen(next));
    return () => {
      live = false;
    };
  }, [f]);

  async function askLauncher() {
    setReopen({ state: "asking" });
    try {
      const to = `${window.location.pathname}${window.location.search}`;
      const r = await f("/api/reopen", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ to }) });
      if (r.ok) return setReopen({ state: "opened" });
      const body = (await r.json().catch(() => ({}))) as { message?: string };
      setReopen({ state: "failed", message: body.message ?? t("openGate.noNewPage") });
    } catch {
      setReopen({ state: "failed", message: t("openGate.noAnswer") });
    }
  }

  if (seen.state === "asking") return null;
  if (seen.state === "in") return <>{children}</>;
  const ways = (
    <>
      <p>
        {shortcutWords()} {seen.earlier ? t("openGate.alreadyRunning") : t("openGate.ifRunning")}
      </p>
      <p>
        {t("openGate.terminalStart")} <code>opensourcebook open</code>{t("openGate.terminalOr")} <code>npm run open</code> {t("openGate.terminalEnd")}
      </p>
    </>
  );
  return (
    <main className="open-gate" style={{ maxWidth: "34rem", margin: "15vh auto", padding: "0 20px" }}>
      {seen.reason === "not_opened" && seen.earlier ? (
        <>
          <h1>{t("openGate.runningTitle")}</h1>
          <p>{t("openGate.startedAgain")}</p>
          {seen.canReopen && (
            <p>
              <button type="button" className="mini go" disabled={reopen.state === "asking" || reopen.state === "opened"} onClick={() => void askLauncher()}>
                {reopen.state === "asking" ? t("openGate.opening") : t("openGate.openFresh")}
              </button>
            </p>
          )}
          {reopen.state === "opened" && <p role="status">{t("openGate.opened")}</p>}
          {reopen.state === "failed" && <p role="alert">{reopen.message}</p>}
          {ways}
        </>
      ) : (
        <>
          <h1>{t("openGate.openTitle")}</h1>
          {seen.reason === "not_opened" ? ways : <p>{seen.message}</p>}
        </>
      )}
      <p>
        {t("openGate.why")}
      </p>
    </main>
  );
}
