import { useMemo, useState, type ReactNode } from "react";
import type { Provider, Providers } from "../api/types";
import { useApi } from "../app/context";
import { ErrorNotice } from "../app/Status";
import { useLoad } from "../app/useLoad";
import { OutlineButton, PrimaryButton } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { ProviderMark } from "../design/ProviderMark";
import { byName, isConnected } from "./rules";
import { KeyForm } from "./KeyForm";
import { InstallStep } from "./InstallStep";
import { SignInStep } from "./SignInStep";
import { AgentAccess } from "../screens/AgentAccess";
import { t } from "../strings";

/** The words under a name; the short ones (phone) are the part not marked long. */
function Status({ p }: { p: Provider }): ReactNode {
  if (p.takesKey) {
    return p.state === "ready" ? (
      <>
        <span className="fr-long">{t("providersStep.keySetUp")}</span>
        <span className="fr-cap">{t("providersStep.keyReady")}</span>
      </>
    ) : (
      <>
        {t("providersStep.pasteKey")}<span className="fr-long">{t("providersStep.orFree")}</span>
      </>
    );
  }
  if (p.state === "ready" && p.signInUnknown) {
    return (
      <>
        <span className="fr-long">{t("providersStep.foundDot")}</span>
        <span className="fr-cap">{t("providersStep.cantTell")}</span>
      </>
    );
  }
  if (p.state === "ready") {
    return (
      <>
        <span className="fr-long">{t("providersStep.foundComma")}</span>
        <span className="fr-cap">{t("providersStep.signedIn")}</span>
      </>
    );
  }
  if (p.state === "signedOut") {
    return (
      <>
        <span className="fr-long">{t("providersStep.foundDot")}</span>
        <span className="fr-cap">{t("providersStep.notSignedIn")}</span>
      </>
    );
  }
  if (p.state === "missing") {
    return (
      <>
        {t("providersStep.notFound")}<span className="fr-long">{t("providersStep.onThisComputer")}</span>
      </>
    );
  }
  return <>{p.headline}</>;
}

/**
 * What to run to connect one the person has not installed, from the engine, with nothing assumed. One that is installed
 * but can't tell whether it is signed in gets only the sign-in, offered in case it is needed.
 */
function HowTo({ p, onCheck, checking, checked }: { p: Provider; onCheck: () => void; checking: boolean; checked: boolean }) {
  const steps: ReactNode[] = [];
  if (p.state !== "signedOut" && !p.signInUnknown) {
    const asBefore = p.install?.command ? (
      <>
        {t("providersStep.installCommand")} <code>{p.install.command}</code>
      </>
    ) : p.install?.url ? (
      <>
        {t("providersStep.installFrom")}{" "}
        <a href={p.install.url} target="_blank" rel="noreferrer">
          {t("providersStep.ownPage")}
        </a>
      </>
    ) : (
      <>{t("providersStep.installHere")}</>
    );
    // Not found: an Install button that runs its own install line, after a yes; the line or page as before where there is none.
    steps.push(p.state === "missing" && p.install?.command ? <InstallStep p={p} fallback={asBefore} onInstalled={onCheck} /> : asBefore);
  }
  if (p.signIn || p.state === "signedOut") steps.push(<SignInStep p={p} onSignedIn={onCheck} />);
  steps.push(<>{t("providersStep.comeBack")}</>);
  return (
    <div className="fr-how" role="group" aria-label={t("providersStep.howToConnectName", { name: p.label })}>
      <b>
        {p.state === "signedOut"
          ? t("providersStep.signInTo", { name: p.label })
          : p.signInUnknown
            ? t("providersStep.signInIfNeeded", { name: p.label })
            : t("providersStep.howToConnectName", { name: p.label })}
      </b>
      <ol>
        {steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {checked && !checking && p.state === "missing" && (
        // Checked again and still not found: an install in a place it is not looked for is seen only after a restart.
        <p className="fr-restart" role="status">
          {t("providersStep.stillNotFound")}
        </p>
      )}
      <OutlineButton onClick={onCheck} disabled={checking}>
        {checking ? t("providersStep.checking") : t("providersStep.checkAgain")}
      </OutlineButton>
    </div>
  );
}

/**
 * Step 1: the agents the engine lists, A to Z, each with Connect or how to
 * connect it. Nothing is picked for the person and none comes first.
 */
export function ProvidersStep({ onNext, onConnected, onChecked }: { onNext: () => void; onConnected: (count: number) => void; onChecked?: () => void }) {
  const client = useApi();
  const loaded = useLoad(() => client.providers(), [client]);
  const [open, setOpen] = useState<string[]>([]);
  const [busy, setBusy] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<unknown>();
  const data = loaded.data;
  const list = useMemo(() => byName(data?.providers ?? []), [data]);
  const connected = list.filter(isConnected).length;

  function replace(next: Providers) {
    loaded.set(next);
    onConnected(next.providers.filter(isConnected).length);
  }
  async function change(p: Provider, on: boolean) {
    setBusy(p.id);
    setError(undefined);
    try {
      replace(await client.updateProvider(p.id, { added: on, enabled: on }));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(undefined);
    }
  }
  async function check() {
    setChecking(true);
    setError(undefined);
    try {
      replace(await client.providers({ fresh: true }));
      setChecked(true);
      onChecked?.();
    } catch (e) {
      setError(e);
    } finally {
      setChecking(false);
    }
  }
  /** The switch for full access of one nothing holds on this computer, kept by the connector. */
  async function setAccess(p: Provider, open: boolean) {
    setBusy(p.id);
    setError(undefined);
    try {
      replace(await client.updateProvider(p.id, { open }));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(undefined);
    }
  }
  /** A key was kept and set up: look again, then connect it. */
  async function keyReady(p: Provider) {
    await check();
    if (!isConnected(p)) await change(p, true);
  }
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));

  const note =
    data && !data.connector.configured
      ? t("providersStep.noConnector")
      : data && !data.connector.reachable
        ? t("providersStep.connectorUnreachable")
        : undefined;

  return (
    <>
      <section className="fr-card" aria-labelledby="fr-h">
        <div className="fr-head">
          <h1 id="fr-h">
            <span className="fr-long">{t("providersStep.titleLong")}</span>
            <span className="fr-short">{t("providersStep.titleShort")}</span>
          </h1>
          <p>
            <span className="fr-long">
              {t("providersStep.leadLong")}
            </span>
            <span className="fr-short">{t("providersStep.leadShort")}</span>
          </p>
        </div>
        {loaded.loading && !data && <p className="fr-line" role="status">{t("providersStep.looking")}</p>}
        {loaded.error !== undefined && !data && (
          <div className="fr-line">
            <ErrorNotice error={loaded.error} />
            <OutlineButton onClick={() => void loaded.reload()}>{t("providersStep.tryAgain")}</OutlineButton>
          </div>
        )}
        {note && (
          <div className="fr-line">
            <p role="status">{note}</p>
            <OutlineButton onClick={() => void check()} disabled={checking}>
              {checking ? t("providersStep.checking") : t("providersStep.checkAgain")}
            </OutlineButton>
          </div>
        )}
        {data && list.length === 0 && !note && <p className="fr-line">{t("providersStep.noneListed")}</p>}
        <ul className="fr-list" aria-label={t("providersStep.listLabel")}>
          {list.map((p) => {
            const on = isConnected(p);
            const expanded = open.includes(p.id);
            // Installed but not signed in: the one thing left, signing in, shows at once, connected or not. One that can't
            // tell whether it is signed in shows the same sign-in, offered in case it is needed; it can be connected anyway.
            const howTo = p.takesKey ? false : p.state === "signedOut" || p.signInUnknown ? true : !on && expanded;
            const keyBox = p.takesKey && (expanded || (!on && p.state === "ready"));
            return (
              <li key={p.id}>
                <div className="fr-row">
                  <span className="fr-logo">
                    <ProviderMark mark={p.mark} label={p.label} size={20} />
                  </span>
                  <span className="fr-who">
                    <b>{p.label}</b>
                    <span>
                      <Status p={p} />
                    </span>
                  </span>
                  {p.takesKey && !on && p.state !== "ready" ? (
                    <OutlineButton aria-label={t("providersStep.useNamed", { label: p.label })} aria-expanded={expanded} onClick={() => toggle(p.id)}>
                      {t("providersStep.useKey")}
                    </OutlineButton>
                  ) : on ? (
                    <span className="fr-on">
                      <span className="fr-ok">
                        <Icon name="check" />
                        {t("providersStep.connected")}
                      </span>
                      <OutlineButton aria-label={t("providersStep.disconnectName", { name: p.label })} disabled={busy === p.id} onClick={() => void change(p, false)}>
                        {t("providersStep.disconnect")}
                      </OutlineButton>
                    </span>
                  ) : p.state === "ready" || p.state === "signedOut" ? (
                    <PrimaryButton aria-label={t("providersStep.connectName", { name: p.label })} disabled={busy === p.id} onClick={() => void change(p, true)}>
                      {t("providersStep.connect")}
                    </PrimaryButton>
                  ) : (
                    <OutlineButton aria-label={t("providersStep.howToConnectName", { name: p.label })} aria-expanded={expanded} onClick={() => toggle(p.id)}>
                      {t("providersStep.howToConnect")}
                    </OutlineButton>
                  )}
                </div>
                {howTo && <HowTo p={p} onCheck={() => void check()} checking={checking} checked={checked} />}
                {on && p.openSwitch && (
                  // Picked: what it may do when it makes something here, and the switch that gives it everything.
                  <div className="fr-how">
                    <AgentAccess provider={p} busy={busy === p.id} onChange={(open) => void setAccess(p, open)} />
                  </div>
                )}
                {keyBox && (
                  <div className="fr-how">
                    <KeyForm onReady={() => void keyReady(p)} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <ErrorNotice error={error} />
      </section>
      <div className="fr-foot">
        <span className="fr-hint">{t("providersStep.hint")}</span>
        <PrimaryButton className="fr-next" disabled={connected === 0} onClick={onNext}>
          {t("providersStep.next")}
        </PrimaryButton>
      </div>
    </>
  );
}
