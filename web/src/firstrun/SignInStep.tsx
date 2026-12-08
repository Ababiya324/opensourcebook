import { useEffect, useRef, useState } from "react";
import { errorText, isApiError } from "../api/errors";
import type { AgentSignInState, Provider } from "../api/types";
import { useApi } from "../app/context";
import { Failure } from "../app/report";
import { ErrorNotice } from "../app/Status";
import { useLoad } from "../app/useLoad";
import { CopyButton, OutlineButton } from "../design/Buttons";
import { t } from "../strings";
import { ManualSteps } from "./ManualSteps";

type Failed = Extract<AgentSignInState, { state: "failed" }>;

/** Why a sign-in failed, in plain words, from the launcher's code; an older launcher's own words otherwise. */
function failedWords(state: Failed, name: string): string {
  switch (state.kind) {
    case "timeout":
      return t("signInStep.failedTimeout");
    case "still-signed-out":
      return t("signInStep.failedSignedOut", { name });
    case "not-installed":
      return t("signInStep.failedNotInstalled", { name });
    case "other":
      return t("signInStep.failedOther", { name });
    default:
      return state.message;
  }
}

/** How often a sign-in that is waiting for the browser is asked how it is going. */
const POLL_MS = 2000;

/**
 * Signing in to an installed agent: a button that has the launcher start the agent's own sign-in, which opens the
 * browser and ends by itself (cli/signin.ts). An agent that can sign in to one of several accounts offers each as its
 * own button ("Sign in with ChatGPT"), and a sign-in that gives a code to enter on its page shows that code large, with
 * a Copy button and the page's link beside it. A failed sign-in says why in plain words, with Report this, then Try
 * again and "Do it yourself" (ManualSteps). Where there is no such button (the web app run alone, a page seen from a
 * phone, a launcher from before it, or an agent whose sign-in asks something in a terminal) the steps to run its
 * sign-in line in a terminal are the way, shown open. Open Sourcebook never sees the login, nor anything the sign-in
 * program says; it only asks how the sign-in is going, and calls `onSignedIn` when it is done.
 */
export function SignInStep({ p, onSignedIn, pollMs = POLL_MS }: { p: Provider; onSignedIn: () => void; pollMs?: number }) {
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

  const none = isApiError(loaded.error) || state === undefined || state.state === "unsupported";
  if (none) {
    if (!p.signIn) return <>{t("signInStep.signInHere", { name: p.label })}</>;
    // No button: its sign-in line by hand. Only this computer's browser reaches the launcher, so a page it turned away
    // is being seen from another device. Whether the line opens a browser is known only where the launcher has a button.
    return (
      <ManualSteps line={p.signIn} system={state?.system} then="follow" elsewhere={isApiError(loaded.error, "this_computer_only")} lead={t("signInStep.byHand", { name: p.label })} open />
    );
  }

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
        <div className="fr-signin-failed">
          {/* A report holds the kind's code and the agent's id; nothing the sign-in program said is ever here. */}
          <ErrorNotice error={new Failure(`agent_sign_in_${(state.kind ?? "other").replace(/-/g, "_")}`, p.id)}>{failedWords(state, p.label)}</ErrorNotice>
          {p.signIn && <ManualSteps line={p.signIn} system={state.system} then={state.lineOpensBrowser ? "browser" : "follow"} onCheck={onSignedIn} />}
        </div>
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
