import { useEffect, useId, useRef, useState } from "react";
import { errorText } from "../api/errors";
import type { ApiKeyView } from "../api/types";
import { useApi } from "../app/context";
import { useLoad } from "../app/useLoad";
import { OutlineButton, PrimaryButton } from "../design/Buttons";
import "./keyform.css";
import { t } from "../strings";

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
  if (!view) return <p className="fr-key-note">{t("keyForm.loading")}</p>;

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
    <div className="fr-key" role="group" aria-label={t("keyForm.group")}>
      {asking ? (
        <form
          className="fr-key-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label htmlFor={`${id}-who`}>{t("keyForm.who")}</label>
          <select id={`${id}-who`} value={chosen?.id ?? ""} onChange={(e) => setProvider(e.target.value)}>
            {view.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          {chosen?.needsKey ? (
            <>
              <label htmlFor={`${id}-key`}>{t("keyForm.yourKey")}</label>
              <input id={`${id}-key`} type="password" autoComplete="off" spellCheck={false} placeholder={t("keyForm.pasteHere")} value={key} onChange={(e) => setKey(e.target.value)} />
              {chosen.keyUrl && (
                <span className="fr-key-note">
                  {t("keyForm.noKeyYet")}{" "}
                  <a href={chosen.keyUrl} target="_blank" rel="noreferrer">
                    {t("keyForm.makeOne", { label: chosen.label })}
                  </a>
                  {t("keyForm.youPay", { label: chosen.label })}
                </span>
              )}
            </>
          ) : (
            <span className="fr-key-note">{t("keyForm.noKeyNeeded")}</span>
          )}
          <span className="fr-key-acts">
            <PrimaryButton type="submit" disabled={busy || !chosen || (chosen.needsKey && !key.trim())}>
              {busy ? t("keyForm.saving") : chosen?.needsKey ? t("keyForm.saveKey") : t("keyForm.useFree")}
            </PrimaryButton>
            {view.saved && (
              <OutlineButton type="button" onClick={() => setChanging(false)}>
                {t("keyForm.cancel")}
              </OutlineButton>
            )}
          </span>
        </form>
      ) : (
        <div className="fr-key-saved">
          <span role="status">
            {view.providers.find((p) => p.id === view.saved!.provider)?.needsKey === false ? t("keyForm.usingFree") : t("keyForm.keySaved", { label: view.saved!.label })}
          </span>
          <span className="fr-key-acts">
            <OutlineButton type="button" onClick={() => setChanging(true)} disabled={busy}>
              {t("keyForm.change")}
            </OutlineButton>
            <OutlineButton type="button" onClick={() => void remove()} disabled={busy}>
              {t("keyForm.remove")}
            </OutlineButton>
          </span>
        </div>
      )}
      {view.saved && view.setup.state === "installing" && (
        <p className="fr-key-note" role="status">
          {t("keyForm.gettingReady")}
        </p>
      )}
      {view.saved && view.setup.state === "failed" && (
        <p className="fr-key-note" role="alert">
          {view.setup.message}{" "}
          <OutlineButton type="button" onClick={() => void again()}>
            {t("keyForm.tryAgain")}
          </OutlineButton>
        </p>
      )}
      {problem !== undefined && (
        <p className="fr-key-note" role="alert">
          {errorText(problem)}
        </p>
      )}
      <details className="fr-key-more">
        <summary>{t("keyForm.howItRuns")}</summary>
        <p>
          {t("keyForm.howItRunsText", { name: view.runner.name, version: view.runner.installed ?? view.runner.version })}
        </p>
      </details>
    </div>
  );
}
