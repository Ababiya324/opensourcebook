import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import type { Provider, ProviderPatch, Providers } from "../api/types";
import { Icon } from "../design/Icon";
import { ProviderMark } from "../design/ProviderMark";
import { AgentAccess } from "./AgentAccess";
import { Switch } from "../design/ui";
import { aToZ } from "../make/makerKey";
import { detailOf, headlineOf, said, tone } from "../project/providers";
import { KeyForm } from "../firstrun/KeyForm";
import { InstallStep } from "../firstrun/InstallStep";
import { SignInStep } from "../firstrun/SignInStep";
import { SectionHead } from "./settings/SectionHead";
import { useNarrow } from "./settings/useNarrow";
import { t } from "../strings";

/**
 * Settings › Providers (engine/docs/api.md, "Providers"; DECISIONS #58):
 * the person's providers, A to Z with none put first, beside the chosen
 * one's details. Each in the list
 * has its mark, version, state and an on/off switch; the details say what
 * to do when it can't answer, how to sign in, and which of its models the
 * chat shows, with a star for favorites. Add provider offers every agent
 * the connector can run that isn't in the list. Never a credential: signing
 * in happens on the person's computer, with the command shown.
 */
export function ProvidersSettings({
  headingId,
  data,
  failed,
  checking,
  selected,
  onSelect,
  onBack,
  onChange,
  onCheck,
}: {
  /** The id the section is labelled by. */
  headingId: string;
  data?: Providers;
  failed: boolean;
  checking: boolean;
  selected?: string;
  onSelect: (id: string) => void;
  /** On a phone, closes the details and goes back to the list. */
  onBack: () => void;
  onChange: (id: string, patch: ProviderPatch) => Promise<void>;
  onCheck: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const narrow = useNarrow();
  const head = (body: ReactNode) => (
    <>
      <SectionHead
        id={headingId}
        title={t("providersSettings.title")}
        action={
          data?.connector.configured && (
            <button type="button" className="pv-check" disabled={checking} onClick={onCheck} title={t("providersSettings.checkEvery")}>
              <Icon name="retry" />
              {checking ? t("providersSettings.checking") : data.connector.checkedAt ? t("providersSettings.checked", { ago: ago(data.connector.checkedAt) }) : t("providersSettings.checkAgain")}
            </button>
          )
        }
      >
        {t("providersSettings.lead")}
      </SectionHead>
      {body}
    </>
  );
  if (!data) return head(<p className="pv-note card">{failed ? t("providersSettings.couldntAsk") : t("providersSettings.checking")}</p>);
  if (!data.connector.configured) {
    return head(
      <p className="pv-note card">
        {t("providersSettings.noConnector")} (<code>services/agent-connector</code>) {t("providersSettings.noConnectorToken")} (<code>CHAT_AGENT_URL</code>, <code>CHAT_AGENT_TOKEN</code>).
      </p>,
    );
  }
  const listed = aToZ(data.providers.filter((p) => p.added));
  const offered = aToZ(data.providers.filter((p) => !p.added));
  // On a phone the list and a provider's details are two views: the details open on their own, with a way back.
  const chosen = listed.find((p) => p.id === selected) ?? (narrow ? undefined : listed[0]);
  const chat = data.picks?.chat?.agent;
  if (narrow && chosen && data.connector.reachable) {
    return (
      <>
        <button type="button" className="sx-back pv-backbar" aria-label={t("providersSettings.backToProviders")} onClick={onBack}>
          <Icon name="chev-l" />
          {t("providersSettings.title")}
        </button>
        <ProviderDetail key={chosen.id} provider={chosen} chatPick={chat === chosen.id} checking={checking} onChange={(patch) => onChange(chosen.id, patch)} onCheck={onCheck} />
      </>
    );
  }
  return head(
    <>
      {!data.connector.reachable ? (
        <div className="pv-note card">
          <span className="dot warn" aria-hidden="true" /> {t("providersSettings.unreachable")}
        </div>
      ) : (
        <div className="pv card">
          <div className="pv-list">
            <ul aria-label={t("providersSettings.yourProviders")}>
              {listed.map((p) => (
                <li key={p.id} className={p.id === chosen?.id ? "on" : ""}>
                  <button type="button" className="pv-item" aria-current={p.id === chosen?.id} onClick={() => onSelect(p.id)}>
                    <ProviderMark mark={p.mark} label={p.label} size={20} />
                    <span className="pv-ab">
                      <b>
                        {p.label}
                        {p.version && <code>v{p.version}</code>}
                      </b>
                      <span title={p.enabled ? said(p) : undefined}>
                        <span className={`dot ${tone(p)}`} aria-hidden="true" />
                        {p.enabled ? said(p) : t("providersSettings.off")}
                      </span>
                    </span>
                  </button>
                  <Switch checked={p.enabled} label={t("providersSettings.useNamed", { label: p.label })} onChange={(enabled) => void onChange(p.id, { enabled })} />
                </li>
              ))}
            </ul>
            {listed.length === 0 && <p className="pv-empty">{t("providersSettings.noneYet")}</p>}
            <button type="button" className="obtn pv-add" disabled={offered.length === 0} onClick={() => setAdding(true)} title={offered.length === 0 ? t("providersSettings.allListed") : undefined}>
              <Icon name="plus" />
              {t("providersSettings.addProvider")}
            </button>
          </div>
          {narrow ? null : chosen ? (
            <ProviderDetail key={chosen.id} provider={chosen} chatPick={chat === chosen.id} checking={checking} onChange={(patch) => onChange(chosen.id, patch)} onCheck={onCheck} />
          ) : (
            <div className="pv-detail" />
          )}
        </div>
      )}
      {adding && (
        <AddProvider
          offered={offered}
          checking={checking}
          onCheck={onCheck}
          onCancel={() => setAdding(false)}
          onAdd={async (p) => {
            await onChange(p.id, { added: true, enabled: true });
            setAdding(false);
            onSelect(p.id);
          }}
        />
      )}
    </>,
  );
}

/** "just now", "3m ago", "2h ago". */
function ago(at: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 1000));
  if (s < 45) return t("providersSettings.justNow");
  if (s < 3600) return t("providersSettings.minutesAgo", { n: Math.round(s / 60) });
  return t("providersSettings.hoursAgo", { n: Math.round(s / 3600) });
}

/**
 * How to connect a provider that can't answer: what is wrong, then the
 * steps its adapter gives (install it, when it isn't installed; sign in
 * once with its own command) and a check-again.
 */
function Setup({ provider: p, checking, onCheck }: { provider: Provider; checking: boolean; onCheck: () => void }) {
  // One that runs on a pasted key: the box for the key, whatever its state, to save, change or remove it.
  if (p.takesKey) {
    return (
      <div className="pv-setup">
        {p.state !== "ready" && <p>{t("providersSettings.pasteKey")}</p>}
        <KeyForm onReady={onCheck} />
      </div>
    );
  }
  // Ready: nothing to set up, unless it can't tell whether it is signed in; then signing in is offered, not asked for.
  if (p.state === "ready" && !p.signInUnknown) return null;
  const install = p.state === "missing" ? p.install : undefined;
  const signIn = Boolean(p.signIn) || p.state === "signedOut" || Boolean(p.signInUnknown);
  return (
    <div className="pv-setup">
      <p>{detailOf(p) ?? headlineOf(p)}</p>
      {(install || signIn) && (
        <ol className="pv-how" aria-label={t("providersSettings.howToConnect", { label: p.label })}>
          {install && (
            <li>
              {install.command ? (
                // An Install button that runs its own install line, after a yes; the steps to run it by hand where there is none.
                <InstallStep p={p} onInstalled={onCheck} />
              ) : (
                <>
                  {t("providersSettings.installItFrom")}
                  <a href={install.url} target="_blank" rel="noreferrer">
                    {t("providersSettings.itsInstallPage")}
                  </a>
                </>
              )}
            </li>
          )}
          {signIn && (
            <li>
              {/* A Sign in button that starts the agent's own sign-in in the browser; the steps to run its line by hand where there is none. */}
              <SignInStep p={p} onSignedIn={onCheck} />
            </li>
          )}
          <li>{t("providersSettings.comeBack")}</li>
        </ol>
      )}
      <button className="mini" type="button" disabled={checking} onClick={onCheck}>
        {checking ? t("providersSettings.checking") : t("providersSettings.checkAgain")}
      </button>
    </div>
  );
}

function ProviderDetail({ provider: p, chatPick, checking, onChange, onCheck }: { provider: Provider; chatPick: boolean; checking: boolean; onChange: (patch: ProviderPatch) => Promise<void>; onCheck: () => void }) {
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const q = filter.trim().toLowerCase();
  const models = p.models.filter((m) => !q || `${m.label} ${m.id}`.toLowerCase().includes(q));
  const hidden = p.models.filter((m) => !m.shown).map((m) => m.id);
  const favorites = p.models.filter((m) => m.favorite).map((m) => m.id);
  const allOff = hidden.length === p.models.length;
  return (
    <section className="pv-detail" aria-label={p.label}>
      <div className="pv-title">
        <ProviderMark mark={p.mark} label={p.label} size={22} />
        <h3>{p.label}</h3>
        {p.version && <code>v{p.version}</code>}
      </div>

      <div className="pv-two">
        <section className="pv-sec" aria-label={t("providersSettings.status")}>
          <h4>{t("providersSettings.status")}</h4>
          <p className="pv-state">
            <span className={`dot ${tone(p)}`} aria-hidden="true" />
            {p.enabled ? headlineOf(p) : t("providersSettings.offNotUsed", { label: p.label })}
            {chatPick && p.enabled && <small>{t("providersSettings.pickedForChat")}</small>}
            {p.workDefault && p.enabled && <small> · {t("providersSettings.defaultLonger")}</small>}
          </p>
        </section>

        {/* One that can't tell whether it is signed in says so in its status, and offers signing in below. */}
        {((p.state === "ready" && !p.signInUnknown) || p.state === "signedOut") && (
          <section className="pv-sec" aria-label={t("providersSettings.account")}>
            <h4>{t("providersSettings.account")}</h4>
            <p className="pv-d">
              {p.state === "ready"
                ? (p.detail ?? (p.takesKey ? t("providersSettings.keySaved") : t("providersSettings.signedIn", { label: p.label })))
                : t("providersSettings.signInBelow")}
            </p>
          </section>
        )}
      </div>
      <Setup provider={p} checking={checking} onCheck={onCheck} />

      {/* A ready agent that can also sign in to other accounts, as the launcher says: optional, each adds its models. */}
      {p.state === "ready" && !p.takesKey && !p.signInUnknown && (
        <SignInStep
          p={p}
          onSignedIn={onCheck}
          optional={{
            lead: t("providersSettings.accountsLead", { label: p.label }),
            around: (body) => (
              <section className="pv-sec pv-accounts" aria-label={t("providersSettings.accounts")}>
                <h4>{t("providersSettings.accounts")}</h4>
                <div className="pv-d">{body}</div>
              </section>
            ),
          }}
        />
      )}

      {(p.held || p.openSwitch) && (
        <section className="pv-sec" aria-label={t("agentAccess.title")}>
          <h4>{t("agentAccess.title")}</h4>
          <AgentAccess
            provider={p}
            busy={saving}
            onChange={(open) => {
              setSaving(true);
              void onChange({ open }).finally(() => setSaving(false));
            }}
          />
        </section>
      )}

      <section className="pv-sec" aria-label={t("providersSettings.models")}>
        <div className="pv-sech">
          <h4>{t("providersSettings.models")}</h4>
          {p.models.length > 0 && <small>{p.models.length === 1 ? t("providersSettings.modelOne") : t("providersSettings.modelMany", { n: p.models.length })}</small>}
        </div>
        <p className="pv-d">{t("providersSettings.pickersShow")}</p>
        {p.models.length === 0 ? (
          <p className="pv-d">{t("providersSettings.noModels", { label: p.label })}</p>
        ) : (
          <>
            <div className="pv-tools">
              <label className="pv-filter">
                <Icon name="search" />
                <input type="search" placeholder={t("providersSettings.filterModels")} aria-label={t("providersSettings.filterModels")} value={filter} onChange={(e) => setFilter(e.target.value)} />
              </label>
              <button className="mini" type="button" onClick={() => void onChange({ hiddenModels: allOff ? [] : p.models.map((m) => m.id) })}>
                {allOff ? t("providersSettings.turnAllOn") : t("providersSettings.turnAllOff")}
              </button>
            </div>
            <ul className="pv-models" aria-label={t("providersSettings.modelsOf", { label: p.label })}>
              {models.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className={`pv-star${m.favorite ? " on" : ""}`}
                    aria-pressed={m.favorite}
                    aria-label={t(m.favorite ? "providersSettings.unstarNamed" : "providersSettings.starNamed", { label: m.label })}
                    onClick={() => void onChange({ favoriteModels: m.favorite ? favorites.filter((id) => id !== m.id) : [...favorites, m.id] })}
                  >
                    <Icon name="star" />
                  </button>
                  <span className="pv-mname">{m.label}</span>
                  <code>{m.id}</code>
                  {p.defaultModel && (m.id === p.defaultModel || m.label.toLowerCase() === p.defaultModel.toLowerCase()) && <small>{t("providersSettings.defaultTag")}</small>}
                  {p.workDefaultModel && (m.id === p.workDefaultModel || m.label.toLowerCase() === p.workDefaultModel.toLowerCase()) && <small>{t("providersSettings.workDefaultTag")}</small>}
                  <Switch
                    checked={m.shown}
                    label={t("providersSettings.showInPickers", { label: m.label })}
                    onChange={(show) => void onChange({ hiddenModels: show ? hidden.filter((id) => id !== m.id) : [...hidden, m.id] })}
                  />
                </li>
              ))}
              {models.length === 0 && <li className="pv-none">{t("providersSettings.noModelMatch", { filter: filter.trim() })}</li>}
            </ul>
          </>
        )}
      </section>

      {p.efforts.length > 0 && (
        <section className="pv-sec" aria-label={t("providersSettings.effort")}>
          <h4>{t("providersSettings.effort")}</h4>
          <p className="pv-d">
            {t("providersSettings.canThink", { label: p.label, efforts: p.efforts.map((e) => e.label.toLowerCase()).join(", ") })}
            {p.defaultEffort ? t("providersSettings.withoutPick", { effort: p.efforts.find((e) => e.id === p.defaultEffort)?.label.toLowerCase() ?? p.defaultEffort }) : "."}
            {p.workDefaultEffort ? t("providersSettings.longerWork", { effort: p.efforts.find((e) => e.id === p.workDefaultEffort)?.label.toLowerCase() ?? p.workDefaultEffort }) : ""} {t("providersSettings.pickPer")} <Link to={{ hash: "#makers" }}>{t("providersSettings.whatMakesWhat")}</Link>.
          </p>
        </section>
      )}

      <div className="pv-foot">
        <button className="obtn" type="button" onClick={() => void onChange({ added: false })}>
          {t("providersSettings.removeFromProviders")}
        </button>
      </div>
    </section>
  );
}

/**
 * Adds a provider in two steps: pick one of the agents the connector can
 * run, then see what it needs (install it, sign in with the command shown)
 * and add it. One that can't answer yet can still be added; the list says
 * what it needs.
 */
function AddProvider({
  offered,
  checking,
  onCheck,
  onCancel,
  onAdd,
}: {
  offered: Provider[];
  checking: boolean;
  onCheck: () => void;
  onCancel: () => void;
  onAdd: (p: Provider) => Promise<void>;
}) {
  const titleId = useId();
  const [step, setStep] = useState<1 | 2>(1);
  const [pickedId, setPickedId] = useState(offered[0]?.id);
  const [busy, setBusy] = useState(false);
  const picked = offered.find((p) => p.id === pickedId);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onCancel]);
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="pv-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="pv-dh">
          <h2 id={titleId}>{t("providersSettings.addProvider")}</h2>
          <button type="button" className="pv-x" aria-label={t("providersSettings.close")} onClick={onCancel}>
            <Icon name="x" />
          </button>
        </div>
        <p className="pv-d">{t("providersSettings.connectLead")}</p>
        <ol className="pv-steps">
          <li className={step === 1 ? "on" : "done"}>
            <span>{step === 1 ? "1" : <Icon name="check" />}</span>{t("providersSettings.stepProvider")}
          </li>
          <li className={step === 2 ? "on" : ""}>
            <span>2</span>{t("providersSettings.stepConnect")}
          </li>
        </ol>
        {step === 1 ? (
          <div className="pv-grid" role="radiogroup" aria-label={t("providersSettings.stepProvider")}>
            {offered.map((p, i) => (
              <button
                key={p.id}
                ref={i === 0 ? first : undefined}
                type="button"
                role="radio"
                aria-checked={p.id === pickedId}
                className={p.id === pickedId ? "on" : ""}
                onClick={() => setPickedId(p.id)}
              >
                <ProviderMark mark={p.mark} label={p.label} size={18} />
                <span>{p.label}</span>
                <small>{p.state === "ready" && !p.signInUnknown ? t("providersSettings.ready") : headlineOf(p)}</small>
                {p.id === pickedId && <Icon name="check" />}
              </button>
            ))}
          </div>
        ) : (
          picked && (
            <div className="pv-connect">
              <div className="pv-title">
                <ProviderMark mark={picked.mark} label={picked.label} size={22} />
                <h3>{picked.label}</h3>
                {picked.version && <code>v{picked.version}</code>}
                <span className={`pv-chip ${tone(picked) === "on" ? "on" : "warn"}`}>
                  <span className="dot" aria-hidden="true" />
                  {picked.state === "ready" && !picked.signInUnknown ? t("providersSettings.ready") : headlineOf(picked)}
                </span>
              </div>
              {picked.state === "ready" && !picked.signInUnknown && <p className="pv-d">{picked.detail ?? t("providersSettings.installedReady")}</p>}
              <Setup provider={picked} checking={checking} onCheck={onCheck} />
            </div>
          )
        )}
        <div className="acts">
          {step === 2 && picked && picked.state !== "ready" && <p className="pv-later">{t("providersSettings.addNowSignInLater")}</p>}
          {step === 1 ? (
            <>
              <button className="btn ghost" type="button" onClick={onCancel}>
                {t("providersSettings.cancel")}
              </button>
              <button className="btn" type="button" disabled={!picked} onClick={() => setStep(2)}>
                {t("providersSettings.next")}
              </button>
            </>
          ) : (
            <>
              <button className="btn ghost" type="button" onClick={() => setStep(1)}>
                {t("providersSettings.back")}
              </button>
              <button
                className="btn"
                type="button"
                disabled={!picked || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onAdd(picked!);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t("providersSettings.addNamed", { label: picked?.label ?? t("providersSettings.providerWord") })}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
