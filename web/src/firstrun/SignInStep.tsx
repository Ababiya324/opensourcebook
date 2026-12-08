import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorText, isApiError } from "../api/errors";
import type { AgentSignInState, Provider } from "../api/types";
import { useApi } from "../app/context";
import { useLoad } from "../app/useLoad";
import { CopyButton, OutlineButton } from "../design/Buttons";
import { t } from "../strings";

/** How often a sign-in that is waiting for the browser is asked how it is going. */
const POLL_MS = 2000;

/**
 * Signing in to an installed agent: a button that has the launcher start the agent's own sign-in, which opens the
 * browser and ends by itself (cli/signin.ts). An agent that can sign in to one of several accounts offers each as its
 * own button ("Sign in with ChatGPT"), and a sign-in that gives a code to enter on its page shows that code large, with
 * a Copy button and the page's link beside it. Where there is no such button (the web app run alone, a launcher from
 * before it, or an agent whose sign-in asks something in a terminal) it says the terminal command, as it always has.
 * Open Sourcebook never sees the login; it only asks how the sign-in is going, and calls `onSignedIn` when it is done.
 * A page that shows the command its own way passes it as `fallback`.
 */
export function SignInStep({ p, onSignedIn, fallback, pollMs = POLL_MS }: { p: Provider; onSignedIn: () => void; fallback?: ReactNode; pollMs?: number }) {
  const client = useApi();
  const loaded = useLoad(() => client.agentSignIn(p.id), [client, p.id]);
  const [now, setNow] = useState<AgentSignInState>();
  const [problem, setProblem] = useState<unknown>();
  const state = now ?? loaded.data;
  const signedIn = useRef(onSignedIn);
  const told = useRef(false);
  useEffect(() => {
    signedIn.current = onSignedIn;
  });

  // While the browser is waited for, ask how it is going until it ends.
  const waiting = state?.state === "waiting";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      client.agentSignIn(p.id).then(setNow, (e: unknown) => setProblem(e));
    }, pollMs);
    return () => clearInterval(timer);
  }, [waiting, client, p.id, pollMs]);
  useEffect(() => {
    if (state?.state === "done" && !told.current) {
      told.current = true;
      signedIn.current();
    }
  }, [state?.state]);

  const terminal = fallback !== undefined ? (
    <>{fallback}</>
  ) : p.signIn ? (
    <>
      {t("signInStep.inTerminal")} <code>{p.signIn}</code>
    </>
  ) : (
    <>{t("signInStep.signInHere", { name: p.label })}</>
  );
  const none = isApiError(loaded.error) || state === undefined || state.state === "unsupported";
  if (none) return terminal;

  async function start(choice?: string) {
    setProblem(undefined);
    told.current = false;
    try {
      setNow(await client.startAgentSignIn(p.id, choice));
    } catch (e) {
      setProblem(e);
    }
  }

  const choices = state.choices && state.choices.length > 1 ? state.choices : undefined;
  const code = state.state === "waiting" ? state.code : undefined;
  return (
    <>
      {choices && !waiting ? (
        <span className="fr-signin-ways">
          <span className="fr-signin-lead">{t(state.state === "failed" ? "signInStep.pickAgain" : "signInStep.pick", { name: p.label })}</span>
          <span className="fr-signin fr-signin-choices">
            {choices.map((c) => (
              <OutlineButton key={c.id} onClick={() => void start(c.id)}>
                {t("signInStep.signInWith", { label: c.label })}
              </OutlineButton>
            ))}
          </span>
        </span>
      ) : (
        <span className="fr-signin">
          <OutlineButton onClick={() => void start()} disabled={waiting}>
            {waiting ? t("signInStep.waiting") : state.state === "failed" ? t("signInStep.tryAgain") : t("signInStep.signIn")}
          </OutlineButton>
          <span>{waiting ? t(code ? "signInStep.finishWithCode" : "signInStep.finish") : t("signInStep.opens", { name: p.label })}</span>
        </span>
      )}
      {code && (
        <span className="fr-signin-code" role="group" aria-label={t("signInStep.codeLabel")}>
          <span className="fr-signin-lead">{t("signInStep.enterCode")}</span>
          <span className="fr-signin-code-row">
            <code className="fr-signin-code-box">{code}</code>
            <CopyButton text={code} label={t("signInStep.copyCode")} />
            {state.state === "waiting" && state.url && (
              <a className="fr-signin-page" href={state.url} target="_blank" rel="noreferrer">
                {t("signInStep.openPage")}
              </a>
            )}
          </span>
        </span>
      )}
      {state.state === "waiting" && state.url && !code && (
        <span className="fr-signin-more">
          {t("signInStep.didNotOpen")}{" "}
          <a href={state.url} target="_blank" rel="noreferrer">
            {t("signInStep.openPage")}
          </a>
        </span>
      )}
      {state.state === "failed" && (
        <span className="fr-signin-more" role="alert">
          {state.message}
        </span>
      )}
      {state.state === "done" && (
        <span className="fr-signin-more" role="status">
          {t("signInStep.signedIn")}
        </span>
      )}
      {problem !== undefined && (
        <span className="fr-signin-more" role="alert">
          {errorText(problem)}
        </span>
      )}
    </>
  );
}
