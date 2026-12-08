import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorText, isApiError } from "../api/errors";
import type { AgentInstallState, Provider } from "../api/types";
import { useApi } from "../app/context";
import { useLoad } from "../app/useLoad";
import { OutlineButton } from "../design/Buttons";
import { t } from "../strings";
import "./install-step.css";

/** How often an install that is running is asked how it is going. */
const POLL_MS = 2000;

/**
 * Installing an agent that is not on this computer: an Install button that first asks, showing the exact line it runs
 * (the agent's own install line for this system, from its adapter through the launcher, cli/agent-install.ts), then
 * has the launcher run it and follows it. When it is done the page checks the agents again (`onInstalled`); signing in
 * is the next step, with the agent's own sign-in. Where there is no button (the web app run alone, a launcher from
 * before it, or a system with no install line for this agent) it shows `fallback`, the line or page as before.
 */
export function InstallStep({ p, fallback, onInstalled, pollMs = POLL_MS }: { p: Provider; fallback: ReactNode; onInstalled: () => void; pollMs?: number }) {
  const client = useApi();
  const loaded = useLoad(() => client.agentInstall(p.id), [client, p.id]);
  const [now, setNow] = useState<AgentInstallState>();
  const [asking, setAsking] = useState(false);
  // From the yes until the launcher answers, so a second press runs nothing twice.
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  const state = now ?? loaded.data;
  const installed = useRef(onInstalled);
  const told = useRef(false);
  useEffect(() => {
    installed.current = onInstalled;
  });

  // While it runs, ask how it is going until it ends.
  const running = state?.state === "installing";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      client.agentInstall(p.id).then(setNow, (e: unknown) => setProblem(e));
    }, pollMs);
    return () => clearInterval(timer);
  }, [running, client, p.id, pollMs]);
  useEffect(() => {
    if (state?.state === "done" && !told.current) {
      told.current = true;
      installed.current();
    }
  }, [state?.state]);

  if (isApiError(loaded.error) || state === undefined || state.state === "unsupported" || !state.command) return <>{fallback}</>;
  const command = state.command;

  async function start() {
    if (starting) return;
    setStarting(true);
    setAsking(false);
    setProblem(undefined);
    told.current = false;
    try {
      setNow(await client.startAgentInstall(p.id, command));
    } catch (e) {
      setProblem(e);
    } finally {
      setStarting(false);
    }
  }

  return (
    <>
      {asking ? (
        <span className="fr-install-ask" role="group" aria-label={t("installStep.installName", { name: p.label })}>
          <span>{t("installStep.ask", { name: p.label })}</span> <code>{command}</code>
          <span className="fr-install">
            <OutlineButton onClick={() => void start()}>{t("installStep.yes")}</OutlineButton>
            <OutlineButton onClick={() => setAsking(false)}>{t("installStep.cancel")}</OutlineButton>
          </span>
        </span>
      ) : (
        <span className="fr-install">
          <OutlineButton aria-label={running ? undefined : t("installStep.installName", { name: p.label })} onClick={() => setAsking(true)} disabled={running || starting}>
            {running ? t("installStep.installing") : state.state === "failed" ? t("installStep.tryAgain") : t("installStep.install")}
          </OutlineButton>
          <span>{running ? t("installStep.takesAWhile") : t("installStep.lead", { name: p.label })}</span>
          {state.url && (
            <a href={state.url} target="_blank" rel="noreferrer">
              {t("installStep.page")}
            </a>
          )}
        </span>
      )}
      {state.state === "failed" && (
        <span className="fr-install-more" role="alert">
          {state.message}
        </span>
      )}
      {state.state === "done" && (
        <span className="fr-install-more" role="status">
          {state.found === false ? t("installStep.notSeen") : t("installStep.installed")}
        </span>
      )}
      {problem !== undefined && (
        <span className="fr-install-more" role="alert">
          {errorText(problem)}
        </span>
      )}
    </>
  );
}
