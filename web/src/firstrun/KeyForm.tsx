import { useEffect, useId, useRef, useState } from "react";
import { errorText } from "../api/errors";
import type { ApiKeyView } from "../api/types";
import { useApi } from "../app/context";
import { useLoad } from "../app/useLoad";
import { OutlineButton, PrimaryButton } from "../design/Buttons";
import "./keyform.css";

/** How often setting up what runs the key is asked how it is going. */
const POLL_MS = 2000;

/**
 * Using an API key: pick who it is from, paste it, save. The launcher keeps it in a file only this person can read and
 * sets up what runs it in Open Sourcebook's own folder the first time (cli/apikey.ts); the key is never shown again or
 * sent back. What runs it is named only under "How it runs". `onReady` is called once a key is kept and set up.
 */
export function KeyForm({ onReady, pollMs = POLL_MS }: { onReady: () => void; pollMs?: number }) {
  const client = useApi();
  const loaded = useLoad(() => client.apiKey(), [client]);
  const [now, setNow] = useState<ApiKeyView>();
  const view = now ?? loaded.data;
  const [provider, setProvider] = useState<string>();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  const [changing, setChanging] = useState(false);
  const ready = useRef(onReady);
  const told = useRef(false);
  const id = useId();
  useEffect(() => {
    ready.current = onReady;
  });

  const installing = view?.setup.state === "installing";
  useEffect(() => {
    if (!installing) return;
    const timer = setInterval(() => {
      client.apiKey().then(setNow, (e: unknown) => setProblem(e));
    }, pollMs);
    return () => clearInterval(timer);
  }, [installing, client, pollMs]);
  const done = Boolean(view?.saved) && view?.setup.state === "done";
  useEffect(() => {
    if (done && !told.current) {
      told.current = true;
      ready.current();
    }
  }, [done]);

  if (loaded.error !== undefined && !view) {
    return (
      <p className="fr-key-note" role="alert">
        {errorText(loaded.error)}
      </p>
    );
  }
  if (!view) return <p className="fr-key-note">Loading…</p>;

  const chosen = view.providers.find((p) => p.id === (provider ?? view.saved?.provider ?? view.providers[0]?.id));
  const asking = !view.saved || changing;

  async function save() {
    if (!chosen) return;
    setBusy(true);
    setProblem(undefined);
    told.current = false;
    try {
      setNow(await client.saveApiKey(chosen.id, chosen.needsKey ? key : undefined));
      setKey("");
      setChanging(false);
    } catch (e) {
      setProblem(e);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setProblem(undefined);
    try {
      setNow(await client.removeApiKey());
    } catch (e) {
      setProblem(e);
    } finally {
      setBusy(false);
    }
  }
  async function again() {
    setProblem(undefined);
    try {
      setNow(await client.setUpApiKey());
    } catch (e) {
      setProblem(e);
    }
  }

  return (
    <div className="fr-key" role="group" aria-label="Use an API key">
      {asking ? (
        <form
          className="fr-key-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label htmlFor={`${id}-who`}>Who your key is from</label>
          <select id={`${id}-who`} value={chosen?.id ?? ""} onChange={(e) => setProvider(e.target.value)}>
            {view.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          {chosen?.needsKey ? (
            <>
              <label htmlFor={`${id}-key`}>Your key</label>
              <input id={`${id}-key`} type="password" autoComplete="off" spellCheck={false} placeholder="Paste it here" value={key} onChange={(e) => setKey(e.target.value)} />
              {chosen.keyUrl && (
                <span className="fr-key-note">
                  No key yet?{" "}
                  <a href={chosen.keyUrl} target="_blank" rel="noreferrer">
                    Make one on {chosen.label}
                  </a>
                  . You pay {chosen.label} for what you use.
                </span>
              )}
            </>
          ) : (
            <span className="fr-key-note">No key needed. These models are free to try, with limits, and their makers may keep what you send.</span>
          )}
          <span className="fr-key-acts">
            <PrimaryButton type="submit" disabled={busy || !chosen || (chosen.needsKey && !key.trim())}>
              {busy ? "Saving…" : chosen?.needsKey ? "Save key" : "Use free models"}
            </PrimaryButton>
            {view.saved && (
              <OutlineButton type="button" onClick={() => setChanging(false)}>
                Cancel
              </OutlineButton>
            )}
          </span>
        </form>
      ) : (
        <div className="fr-key-saved">
          <span role="status">
            {view.providers.find((p) => p.id === view.saved!.provider)?.needsKey === false ? "Using free models, no key." : `Your ${view.saved!.label} key is saved on this computer.`}
          </span>
          <span className="fr-key-acts">
            <OutlineButton type="button" onClick={() => setChanging(true)} disabled={busy}>
              Change
            </OutlineButton>
            <OutlineButton type="button" onClick={() => void remove()} disabled={busy}>
              Remove
            </OutlineButton>
          </span>
        </div>
      )}
      {view.saved && view.setup.state === "installing" && (
        <p className="fr-key-note" role="status">
          Getting ready to use it. The first time takes a minute or two.
        </p>
      )}
      {view.saved && view.setup.state === "failed" && (
        <p className="fr-key-note" role="alert">
          {view.setup.message}{" "}
          <OutlineButton type="button" onClick={() => void again()}>
            Try again
          </OutlineButton>
        </p>
      )}
      {problem !== undefined && (
        <p className="fr-key-note" role="alert">
          {errorText(problem)}
        </p>
      )}
      <details className="fr-key-more">
        <summary>How it runs</summary>
        <p>
          Your key is kept in a file on this computer that only you can read, and is sent only to the provider it is from. Open Sourcebook runs it through {view.runner.name}{" "}
          {view.runner.installed ?? view.runner.version}, which it installs in its own folder, apart from any {view.runner.name} you have yourself.
        </p>
      </details>
    </div>
  );
}
