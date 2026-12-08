import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { errorText, isApiError } from "../api/errors";
import type { AgentInstallState, Provider } from "../api/types";
import { useApi } from "../app/context";
import { Failure } from "../app/report";
import { ErrorNotice } from "../app/Status";
import { useLoad } from "../app/useLoad";
import { OutlineButton, PRIMARY_BUTTON } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { t } from "../strings";
import { ManualSteps } from "./ManualSteps";
import "./install-step.css";

type Failed = Extract<AgentInstallState, { state: "failed" }>;

/** Why an install failed, in plain words, from the launcher's reason code; an older launcher's own words otherwise. */
function failedWords(state: Failed, name: string): string {
  switch (state.reason) {
    case "offline":
      return t("installStep.failedOffline", { name });
    case "permission":
      return t("installStep.failedPermission", { name });
    case "missing-tool":
      return state.tool ? t("installStep.failedMissingTool", { tool: state.tool }) : t("installStep.failedMissingSomething");
    case "timeout":
      return t("installStep.failedTimeout", { name });
    case "other":
      return t("installStep.failedOther", { name });
    default:
      return state.message;
  }
}

/** A failed install: why, in plain words, with what the installer said behind a button, and Report this. */
function InstallFailed({ state, name }: { state: Failed; name: string }) {
  const [said, setSaid] = useState(false);
  const box = useId();
  // A report holds the reason's code and the agent's id; never what the installer said, a path or the line.
  const failure = new Failure(`agent_install_${(state.reason ?? "other").replace(/-/g, "_")}`, state.agent);
  return (
    <ErrorNotice error={failure}>
      <span className="fr-install-why">{failedWords(state, name)}</span>
      {state.tail && (
        <>
          <button type="button" className="fr-said-toggle" aria-expanded={said} aria-controls={said ? box : undefined} onClick={() => setSaid((v) => !v)}>
            {t(said ? "installStep.hideSaid" : "installStep.showSaid")}
          </button>
          {said && (
            <pre id={box} className="fr-said" tabIndex={0} aria-label={t("installStep.saidLabel")}>
              {state.tail}
            </pre>
          )}
        </>
      )}
    </ErrorNotice>
  );
}

/** How often an install that is running is asked how it is going. */
const POLL_MS = 2000;

/**
 * Installing an agent that is not on this computer: an Install button that first asks, showing the exact line it runs
 * (the agent's own install line for this system, from its adapter through the launcher, cli/agent-install.ts), then
 * has the launcher run it and follows it. When it is done the page checks the agents again (`onInstalled`); signing in
 * is the next step, with the agent's own sign-in. A failed install says why in plain words, with Report this, then the
 * ways forward in order: Try again, the agent's install page, and "Do it yourself" (ManualSteps). Where there is no
 * button (the web app run alone, a page seen from a phone, a launcher from before it, or a system with no install line
 * for this agent) the steps to run the line in a terminal are the way, shown open; `fallback` is for no line at all.
 */
export function InstallStep({ p, fallback = null, onInstalled, pollMs = POLL_MS }: { p: Provider; fallback?: ReactNode; onInstalled: () => void; pollMs?: number }) {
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
  const yes = useRef<HTMLButtonElement>(null);
  const install = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);
  useEffect(() => {
    installed.current = onInstalled;
  });
  // Focus follows the ask: on "Yes, install" when it opens, back on Install when it closes.
  useEffect(() => {
    if (asking) yes.current?.focus();
    else if (wasAsking.current) install.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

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

  if (isApiError(loaded.error) || state === undefined || state.state === "unsupported" || !state.command) {
    // No button: the line to run by hand, for the launcher's system when it said it. Only this computer's browser reaches
    // the launcher, so a page it turned away is being seen from another device.
    const line = state?.command ?? p.install?.command;
    const page = state?.url ?? p.install?.url;
    if (!line) return <>{fallback}</>;
    return (
      <div className="fr-install-step">
        <ManualSteps line={line} system={state?.system} then="install" elsewhere={isApiError(loaded.error, "this_computer_only")} lead={t("installStep.byHand", { name: p.label })} open />
        {page && (
          <a className="fr-install-page" href={page} target="_blank" rel="noreferrer">
            {t("installStep.page")}
          </a>
        )}
      </div>
    );
  }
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
    <div className="fr-install-step">
      {asking ? (
        <div className="fr-install-ask" role="group" aria-label={t("installStep.installName", { name: p.label })}>
          <span>{t("installStep.ask", { name: p.label })}</span> <code className="fr-install-cmd">{command}</code>
          <span className="fr-install fr-install-acts">
            <button ref={yes} type="button" className={PRIMARY_BUTTON} onClick={() => void start()}>
              {t("installStep.yes")}
            </button>
            <OutlineButton onClick={() => setAsking(false)}>{t("installStep.cancel")}</OutlineButton>
          </span>
        </div>
      ) : state.state === "done" ? null : (
        <>
          <span className="fr-install">
            <button
              ref={install}
              type="button"
              className={PRIMARY_BUTTON}
              aria-label={running ? undefined : t("installStep.installName", { name: p.label })}
              onClick={() => setAsking(true)}
              disabled={running || starting}
            >
              {running ? t("installStep.installing") : state.state === "failed" ? t("installStep.tryAgain") : t("installStep.install")}
            </button>
            {!running && <span className="fr-install-lead">{t("installStep.lead", { name: p.label })}</span>}
            {state.url && (
              <a className="fr-install-page" href={state.url} target="_blank" rel="noreferrer">
                {t("installStep.page")}
              </a>
            )}
          </span>
          {running && (
            <>
              <span className="fr-install-bar" aria-hidden="true">
                <i />
              </span>
              <span className="fr-install-lead">{t("installStep.takesAWhile")}</span>
            </>
          )}
        </>
      )}
      {/* Once it is done only what came of it shows: the tick, or the warn that it is not seen yet. */}
      {state.state === "failed" && (
        <>
          <InstallFailed state={state} name={p.label} />
          <ManualSteps line={command} system={state.system} then="install" onCheck={onInstalled} />
        </>
      )}
      {state.state === "done" &&
        (state.found === false ? (
          <div className="notice warn fr-install-more" role="status">
            {t("installStep.notSeen")}
          </div>
        ) : (
          <span className="fr-install-ok" role="status">
            <Icon name="check" />
            {t("installStep.installed")}
          </span>
        ))}
      {problem !== undefined && (
        <div className="notice error fr-install-more" role="alert">
          {errorText(problem)}
        </div>
      )}
    </div>
  );
}
