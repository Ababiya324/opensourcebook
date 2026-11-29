import { useEffect, useRef, useState } from "react";
import { errorText, isApiError } from "../api/errors";
import type { AgentSignInState, Provider } from "../api/types";
import { useApi } from "../app/context";
import { useLoad } from "../app/useLoad";
import { OutlineButton } from "../design/Buttons";

/** How often a sign-in that is waiting for the browser is asked how it is going. */
const POLL_MS = 2000;

/**
 * Signing in to an installed agent: a button that has the launcher start the agent's own sign-in, which opens the
 * browser and ends by itself (cli/signin.ts). Where there is no such button (the web app run alone, a launcher from
 * before it, or an agent whose sign-in asks something in a terminal) it says the terminal command, as it always has.
 * Open Sourcebook never sees the login; it only asks how the sign-in is going, and calls `onSignedIn` when it is done.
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

  const terminal = p.signIn ? (
    <>
      Sign in once in a terminal: <code>{p.signIn}</code>
    </>
  ) : (
    <>Sign in to {p.label} on this computer.</>
  );
  const none = isApiError(loaded.error) || state === undefined || state.state === "unsupported";
  if (none) return terminal;

  async function start() {
    setProblem(undefined);
    told.current = false;
    try {
      setNow(await client.startAgentSignIn(p.id));
    } catch (e) {
      setProblem(e);
    }
  }

  return (
    <>
      <span className="fr-signin">
        <OutlineButton onClick={() => void start()} disabled={waiting}>
          {waiting ? "Waiting for your browser…" : state.state === "failed" ? "Try again" : "Sign in"}
        </OutlineButton>
        <span>{waiting ? "Finish signing in in the browser that opened; this page notices by itself." : `Opens your browser so you can sign in to ${p.label}; this page notices by itself.`}</span>
      </span>
      {state.state === "waiting" && state.url && (
        <span className="fr-signin-more">
          The browser did not open?{" "}
          <a href={state.url} target="_blank" rel="noreferrer">
            Open the sign-in page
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
          Signed in. Checking…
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
