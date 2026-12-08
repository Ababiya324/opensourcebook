import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { errorText, isApiError } from "../api/errors";
import type { VoiceOption, VoiceServiceView, VoiceSetup as Setup } from "../api/types";
import { useApi } from "../app/context";
import { useLoad } from "../app/useLoad";
import { CopyButton, OUTLINE_BUTTON, PRIMARY_BUTTON } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { KEY_GUIDES, type KeyGuide as Guide } from "./keyGuides";
import { serviceReady as ready } from "./ready";
import { useSample } from "./useSample";
import "./voice.css";
import { t } from "../strings";

export interface VoiceSetupProps {
  /** Called once a voice service is in use with its voice: the setup is done. */
  onDone?(): void;
  /** Tighter, for first-time setup: no closing line, and nothing shown until a service is picked. */
  compact?: boolean;
  /** The service to open on, when a link asks for one; the one in use otherwise. */
  start?: string;
}

/**
 * The voice that speaks videos and audio (engine/docs/api.md, "Voice"): the
 * services the engine lists, a key for one that needs it, the voices of the
 * person's own account with a sample of each, and for one that runs on this
 * computer the command that installs it. A key is typed once and sent once;
 * the engine only ever answers whether one is set and its last four
 * characters, and that is all this shows of it.
 */
export function VoiceSetup({ onDone, compact = false, start }: VoiceSetupProps) {
  const client = useApi();
  const setup = useLoad(() => client.voice(), [client]);
  const [tab, setTab] = useState<string | undefined>(start);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  const s = setup.data;
  if (!s) {
    const off = isApiError(setup.error, "voice_unavailable");
    return (
      <div className="vs">
        <div className="vs-card">
          <p className="vs-d" role="status">
            {setup.loading
              ? t("voice.checking")
              : off
                ? t("voiceSetup.serviceOff")
                : errorText(setup.error)}
          </p>
          {!setup.loading && (
            <button className={OUTLINE_BUTTON} type="button" onClick={() => void setup.reload()}>
              <Icon name="retry" />
              {t("voice.checkAgain")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const shownId = (tab && s.services.some((x) => x.id === tab) ? tab : undefined) ?? s.service ?? (compact ? undefined : s.services[0]?.id);
  const service = s.services.find((x) => x.id === shownId);
  const local = s.services.find((x) => x.where === "local");

  async function act(call: () => Promise<Setup>, done = false) {
    setBusy(true);
    setError(undefined);
    try {
      const next = await call();
      setup.set(next);
      if (done && next.service) onDone?.();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  /** One service's view after a key change, laid into the setup. */
  function replaceService(view: VoiceServiceView) {
    if (!s) return;
    setup.set({ ...s, services: s.services.map((x) => (x.id === view.id ? view : x)) });
  }

  return (
    <div className={`vs${compact ? " compact" : ""}`}>
      <div className="vs-card">
        <ServiceCards
          setup={s}
          shown={shownId}
          onShow={(id) => {
            setTab(id);
            setError(undefined);
          }}
        />
        {!service ? (
          <p className="vs-d">{t("voiceSetup.pickOne")}</p>
        ) : service.where === "local" ? (
          <LocalSetup service={service} checking={setup.loading} onCheck={() => void setup.reload()} />
        ) : service.needsKey ? (
          <>
            {!service.keySet && KEY_GUIDES[service.id] ? (
              // The field is the guide's last step until a key is set.
              <KeyGuide service={service} guide={KEY_GUIDES[service.id]!}>
                <KeyField key={service.id} service={service} onSaved={replaceService} onCleared={(next) => setup.set(next)} onError={setError} inGuide />
              </KeyGuide>
            ) : (
              <KeyField key={service.id} service={service} onSaved={replaceService} onCleared={(next) => setup.set(next)} onError={setError} />
            )}
            {!service.keySet && local && (
              <FreeVoice
                service={local}
                checking={setup.loading}
                onCheck={() => void setup.reload()}
                onUse={() => {
                  setTab(local.id);
                  setError(undefined);
                }}
              />
            )}
          </>
        ) : null}
        {s.note && <p className="vs-d">{s.note}</p>}
        {error !== undefined && (
          <p className="vs-err notice error" role="alert">
            {errorText(error)}
          </p>
        )}
      </div>

      {service && ready(service) && (
        <Voices
          key={service.id}
          service={service}
          setup={s}
          busy={busy}
          onPick={(voice) => void act(() => client.setVoice({ service: service.id, voice }), true)}
        />
      )}

      {!compact && (
        <p className="vs-foot">
          {t("voiceSetup.fromAccount")}
          {local ? ` ${t("voiceSetup.localNoKey", { name: local.label })}` : ""}
        </p>
      )}
    </div>
  );
}

/**
 * The key of a service that needs one. A password field, cleared once sent;
 * a key already kept shows only that it is set and its last four characters.
 */
function KeyField({
  service: s,
  onSaved,
  onCleared,
  onError,
  inGuide = false,
}: {
  service: VoiceServiceView;
  onSaved: (view: VoiceServiceView) => void;
  onCleared: (setup: Setup) => void;
  onError: (e: unknown) => void;
  /** Inside the guide's "Paste it here" step, which says what the field is, so its label is for a screen reader only. */
  inGuide?: boolean;
}) {
  const client = useApi();
  const field = useId();
  const [key, setKey] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);
  // The engine's own words ("Your ElevenLabs key"), once.
  const name = s.keyLabel ?? t("voiceSetup.yourKey", { name: s.label });

  async function save() {
    const typed = key.trim();
    if (!typed) return;
    setBusy(true);
    onError(undefined);
    try {
      const view = await client.setVoiceKey(s.id, typed);
      setKey("");
      setReplacing(false);
      onSaved(view);
    } catch (e) {
      // A refused key is not kept; the field is emptied so it is not left on screen either.
      setKey("");
      onError(e);
    } finally {
      setBusy(false);
    }
  }
  async function clear() {
    setBusy(true);
    onError(undefined);
    try {
      onCleared(await client.clearVoiceKey(s.id));
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  if (s.keySet && !replacing) {
    return (
      <div className="vs-key">
        <span className="vs-lbl">{name}</span>
        <div className="vs-keyset">
          <span>
            {t("voiceSetup.keyIsSet")}{s.keyHint ? <>{t("voiceSetup.endingIn")} <code>{s.keyHint}</code></> : ""}
          </span>
          <button className={OUTLINE_BUTTON} type="button" disabled={busy} onClick={() => setReplacing(true)}>
            {t("voiceSetup.replaceKey")}
          </button>
          <button className={OUTLINE_BUTTON} type="button" disabled={busy} onClick={() => void clear()}>
            {t("voiceSetup.removeKey")}
          </button>
        </div>
        <KeyNote service={s} />
      </div>
    );
  }
  return (
    <form
      className="vs-key"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className={inGuide ? "sr-only" : "vs-lbl"} htmlFor={field}>
        {name}
      </label>
      <div className="vs-keyrow">
        <input
          id={field}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={t("voiceSetup.pasteKey")}
          value={key}
          maxLength={400}
          onChange={(e) => setKey(e.target.value)}
        />
        <button className={PRIMARY_BUTTON} type="submit" disabled={busy || !key.trim()}>
          {busy ? t("voice.checking") : t("voiceSetup.saveAndCheck")}
        </button>
        {replacing && (
          <button className={OUTLINE_BUTTON} type="button" disabled={busy} onClick={() => (setKey(""), setReplacing(false))}>
            {t("voiceSetup.cancel")}
          </button>
        )}
      </div>
      <KeyNote service={s} />
    </form>
  );
}

function KeyNote({ service: s }: { service: VoiceServiceView }) {
  // A service with a guide shows its steps above the field until a key is set; the one link is for the rest.
  const guided = !s.keySet && Boolean(KEY_GUIDES[s.id]);
  return (
    <p className="vs-d">
      {t("voiceSetup.keptHere")}
      {s.keyHelpUrl && !guided && (
        <>
          {" "}
          <a href={s.keyHelpUrl} target="_blank" rel="noreferrer">
            {t("voiceSetup.whereKey")}
          </a>
        </>
      )}
    </p>
  );
}

/**
 * How to get a key for a hosted service, from its guide (`keyGuides.ts`): what it costs with a link to its own prices,
 * then numbered steps from signing up to copying the key, the last one holding the key field (`children`).
 */
function KeyGuide({ service: s, guide, children }: { service: VoiceServiceView; guide: Guide; children: ReactNode }) {
  const heading = useId();
  return (
    <section className="vs-guide" aria-labelledby={heading}>
      <b className="vs-guide-h" id={heading}>
        {t("voiceKeyGuide.title", { name: s.label })}
      </b>
      <p className="vs-cost">
        <b>{t("voiceKeyGuide.cost")}:</b> {t(guide.cost)}{" "}
        <a href={guide.pricingUrl} target="_blank" rel="noreferrer">
          {t("voiceKeyGuide.pricing", { name: s.label })}
        </a>
      </p>
      <ol className="vs-steps">
        {guide.steps.map((step) => (
          <li key={step.text}>
            {t(step.text)}
            {step.link && (
              <>
                {" "}
                <a className="vs-out" href={step.link.url} target="_blank" rel="noreferrer">
                  {t(step.link.label)}
                  <OutMark />
                </a>
              </>
            )}
          </li>
        ))}
        <li>
          {t("voiceKeyGuide.pasteHere")}
          {children}
        </li>
      </ol>
    </section>
  );
}

/** The small mark on a link that opens another site. */
function OutMark() {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14 5h5v5M19 5l-8 8M11 7H5v12h12v-6" />
    </svg>
  );
}

/** The free voice beside a key: one that runs on this computer, its Install button when it isn't installed yet, else a button to use it. */
function FreeVoice({ service: s, checking, onCheck, onUse }: { service: VoiceServiceView; checking: boolean; onCheck: () => void; onUse: () => void }) {
  const heading = useId();
  return (
    <section className="vs-free" aria-labelledby={heading}>
      <div className="vs-free-t">
        <b className="vs-free-h" id={heading}>
          {t("voiceKeyGuide.freeTitle")}
        </b>
        <p className="vs-d">{t("voiceKeyGuide.freeText", { name: s.label })}</p>
      </div>
      {s.installed ? (
        <button className={OUTLINE_BUTTON} type="button" onClick={onUse}>
          {t("voiceKeyGuide.useFree")}
        </button>
      ) : (
        <LocalSetup service={s} checking={checking} onCheck={onCheck} noCommand />
      )}
    </section>
  );
}

/** How often the screen asks how an install is going. */
const INSTALL_POLL_MS = 3000;

/**
 * A voice that runs on this computer: installed or not. If not, a button that has the launcher install it with the
 * Node Open Sourcebook came with (cli/voice.ts), and the command that does the same in a terminal, run once (left out
 * beside a key, where the button is enough).
 */
function LocalSetup({ service: s, checking, onCheck, noCommand = false }: { service: VoiceServiceView; checking: boolean; onCheck: () => void; noCommand?: boolean }) {
  const client = useApi();
  const [install, setInstall] = useState<{ state: "idle" | "installing" | "failed"; message?: string }>({ state: "idle" });
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  if (s.installed) return null;

  async function follow(): Promise<void> {
    for (;;) {
      if (!alive.current) return;
      const now = await client.voiceInstall(s.id);
      if (now.state === "installing") {
        await new Promise((done) => setTimeout(done, INSTALL_POLL_MS));
        continue;
      }
      if (now.state === "done") {
        setInstall({ state: "idle" });
        onCheck();
      } else setInstall({ state: "failed", message: now.state === "failed" ? now.message : t("voiceSetup.installStopped") });
      return;
    }
  }
  async function start() {
    setInstall({ state: "installing" });
    try {
      const started = await client.installVoice(s.id);
      if (started.state === "failed") setInstall({ state: "failed", message: started.message });
      else await follow();
    } catch (e) {
      if (alive.current) setInstall({ state: "failed", message: errorText(e) });
    }
  }

  const installing = install.state === "installing";
  return (
    <div className="vs-local">
      <p className="vs-d">{t("voiceSetup.notInstalledYet")}</p>
      <div className="vs-install">
        {/* The main action where this is the service shown; beside a key, one of the rest. */}
        <button className={noCommand ? OUTLINE_BUTTON : PRIMARY_BUTTON} type="button" disabled={installing || checking} onClick={() => void start()}>
          {installing ? t("voiceSetup.installing") : t("voiceSetup.install")}
        </button>
        {installing && (
          <span className="vs-d" role="status">
            {t("voiceSetup.installNote")}
          </span>
        )}
      </div>
      {install.state === "failed" && (
        <p className="vs-err notice error" role="alert">
          {install.message}
        </p>
      )}
      {s.install && !noCommand && (
        <>
          <p className="vs-d">{t("voiceSetup.runOnce")}{s.install.folder ? <>{t("voiceSetup.inFolder")} <code>{s.install.folder}</code></> : ""}{t("voiceSetup.thenCheck")}</p>
          <div className="vs-cmd">
            <code>{s.install.command}</code>
            <CopyButton text={s.install.command} />
          </div>
        </>
      )}
      <button className={OUTLINE_BUTTON} type="button" disabled={checking || installing} onClick={onCheck}>
        {checking ? t("voice.checking") : t("voice.checkAgain")}
      </button>
    </div>
  );
}

/** Where a service runs and what it needs, in a few words. */
function whereLine(s: VoiceServiceView): string {
  if (s.where === "local") return t("voiceSetup.whereLocal");
  return s.needsKey ? t("voiceSetup.whereHostedKey") : t("voiceSetup.whereHosted");
}

/** A service's state in one short word or two, with its tone; none when there is nothing to set up. */
function statusOf(s: VoiceServiceView): { text: string; tone: "ok" | "warn" | "plain" } | undefined {
  if (s.where === "local") return s.installed ? { text: t("voiceSetup.installed"), tone: "ok" } : { text: t("voiceSetup.notInstalled"), tone: "plain" };
  if (!s.needsKey) return undefined;
  if (!s.keySet) return { text: t("voiceSetup.keyNotSet"), tone: "plain" };
  return s.health && !s.health.ok ? { text: t("voiceSetup.keyProblem"), tone: "warn" } : { text: t("voiceSetup.keySet"), tone: "ok" };
}

/** "Who speaks": each service the engine lists as a card to pick, with where it runs, what it is and its state. */
function ServiceCards({ setup, shown, onShow }: { setup: Setup; shown: string | undefined; onShow: (id: string) => void }) {
  const label = useId();
  const base = useId();
  const group = useRef<HTMLDivElement>(null);
  const ids = setup.services.map((x) => x.id);
  // One stop for Tab: the card shown, else the first.
  const stop = shown !== undefined && ids.includes(shown) ? shown : ids[0];
  /** Arrow keys move between the cards and show the one they land on, as radio buttons do. */
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const at = ids.indexOf(stop ?? "");
    const next = arrowed(e.key, at, ids.length);
    if (next === undefined) return;
    e.preventDefault();
    onShow(ids[next]!);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  }
  return (
    <div className="vs-who-speaks">
      <span className="vs-lbl" id={label}>
        {t("voiceSetup.whoSpeaks")}
      </span>
      <div className="vs-svcs" role="radiogroup" aria-labelledby={label} ref={group} onKeyDown={onKey}>
        {setup.services.map((x) => {
          const on = x.id === shown;
          const status = statusOf(x);
          const id = `${base}-${x.id}`;
          return (
            <button key={x.id} type="button" role="radio" aria-checked={on} tabIndex={x.id === stop ? 0 : -1} className={`vs-svc${on ? " on" : ""}`} aria-labelledby={`${id}-n`} aria-describedby={`${id}-d`} onClick={() => onShow(x.id)}>
              <span className="vs-svc-h">
                <span className="vs-radio" aria-hidden="true" />
                <b id={`${id}-n`}>{x.label}</b>
              </span>
              <span id={`${id}-d`} className="vs-svc-d">
                <span className="vs-svc-where">{whereLine(x)}</span>
                <span className="vs-svc-about">{x.about}</span>
                {(status || setup.service === x.id) && (
                  <span className="vs-pills">
                    {status && (
                      <span className={`vs-pill ${status.tone}`}>
                        {status.tone === "ok" && <span className="dot" aria-hidden="true" />}
                        {status.text}
                      </span>
                    )}
                    {setup.service === x.id && <span className="vs-pill use">{t("voice.inUse")}</span>}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Where an arrow key goes from `at` in a list of `n`, wrapping around; none for any other key. */
function arrowed(key: string, at: number, n: number): number | undefined {
  if (n === 0) return undefined;
  if (key === "ArrowDown" || key === "ArrowRight") return at < 0 ? 0 : (at + 1) % n;
  if (key === "ArrowUp" || key === "ArrowLeft") return at < 0 ? n - 1 : (at - 1 + n) % n;
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  return undefined;
}

/** How many voices show before "Show all". */
const FIRST = 5;

/** The voices a ready service offers, each with a sample to play, filtered by language when they differ. */
function Voices({ service: s, setup, busy, onPick }: { service: VoiceServiceView; setup: Setup; busy: boolean; onPick: (voiceId: string | null) => void }) {
  const client = useApi();
  const voices = useLoad(async (): Promise<VoiceOption[]> => (s.listsVoices ? client.voiceOptions(s.id) : []), [client, s.id, s.keySet, s.installed]);
  const inUse = setup.service === s.id;
  const health = s.health;
  const { playing, failed, play } = useSample(s.id);
  const [only, setOnly] = useState<string>();
  const [all, setAll] = useState(false);
  const rowId = useId();
  const listRef = useRef<HTMLUListElement>(null);

  const list = voices.data ?? [];
  const languages = [...new Set(list.map((v) => v.language).filter((l): l is string => Boolean(l)))];
  const filter = only && languages.includes(only) ? only : undefined;
  const matching = filter ? list.filter((v) => v.language === filter) : list;
  const pickedId = inUse ? setup.voice?.id : undefined;
  let shown = all ? matching : matching.slice(0, FIRST);
  const picked = matching.find((v) => v.id === pickedId);
  if (picked && !shown.includes(picked)) shown = [...shown, picked];
  // One stop for Tab in the list: the voice in use, else the first. Arrow keys only move between voices; a press picks one.
  const listStop = picked ? picked.id : shown[0]?.id;
  function onListKey(e: KeyboardEvent<HTMLUListElement>) {
    const radios = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
    const at = radios.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const next = arrowed(e.key, at, radios.length);
    if (next === undefined) return;
    e.preventDefault();
    radios[next]?.focus();
  }

  return (
    <section className="vs-card vs-voices" aria-label={t("voiceSetup.pickVoice")}>
      <div className="vs-vh">
        <div className="vs-vt">
          <span className="vs-lbl">{t("voice.voice")}</span>
          {s.listsVoices && s.samples && <span className="vs-d">{t("voiceSetup.pressPlay")}</span>}
        </div>
        {health &&
          (health.ok ? (
            <span className="vs-ok">
              <span className="dot" aria-hidden="true" />
              {s.where === "hosted" ? t("voiceSetup.keyWorks") : t("voiceSetup.works")}
            </span>
          ) : (
            <span className="vs-warn">
              <span className="dot" aria-hidden="true" />
              {health.message}
            </span>
          ))}
      </div>
      {languages.length > 1 && (
        <div className="vs-chips" role="group" aria-label={t("voiceSetup.showVoices")}>
          <button type="button" className="vs-chip" aria-pressed={!filter} onClick={() => setOnly(undefined)}>
            {t("voiceSetup.all", { n: list.length })}
          </button>
          {languages.map((l) => (
            <button key={l} type="button" className="vs-chip" aria-pressed={filter === l} onClick={() => setOnly(l)}>
              {l}
            </button>
          ))}
        </div>
      )}
      {!s.listsVoices ? (
        <div className="vs-row">
          <span className="vs-who">
            <b>{s.label}</b>
            <span>{s.about}</span>
          </span>
          {inUse ? (
            <span className="mini on">{t("voice.inUse")}</span>
          ) : (
            <button className="mini" type="button" disabled={busy} onClick={() => onPick(null)}>
              {t("voiceSetup.use", { name: s.label })}
            </button>
          )}
        </div>
      ) : voices.data === undefined ? (
        <p className="vs-d" role="status">
          {voices.error !== undefined ? errorText(voices.error) : t("voice.asking")}
        </p>
      ) : voices.data.length === 0 ? (
        <p className="vs-d">{t("voiceSetup.noVoices", { name: s.label })}</p>
      ) : (
        <>
          <ul className="vs-list" role="radiogroup" aria-label={t("voice.voicesOf", { name: s.label })} ref={listRef} onKeyDown={onListKey}>
            {shown.map((v) => {
              const on = pickedId === v.id;
              const sounding = playing === v.id;
              const about = [v.description, v.language].filter(Boolean).join(" · ");
              return (
                <li key={v.id} className={`${on ? "on" : ""}${sounding ? " playing" : ""}`}>
                  {s.samples && v.sample ? (
                    <button type="button" className="vs-play" aria-label={t(sounding ? "voice.stopName" : "voice.playName", { name: v.label })} aria-pressed={sounding} onClick={() => play(v.id)}>
                      <Icon name={sounding ? "pause" : "play"} />
                    </button>
                  ) : (
                    <span className="vs-play none" aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={v.id === listStop ? 0 : -1}
                    className="vs-pick"
                    aria-labelledby={`${rowId}-${v.id}`}
                    {...(about ? { "aria-describedby": `${rowId}-${v.id}-d` } : {})}
                    disabled={busy}
                    onClick={() => !on && onPick(v.id)}
                  >
                    <span className="vs-who">
                      <b id={`${rowId}-${v.id}`}>{v.label}</b>
                      {about && <span id={`${rowId}-${v.id}-d`}>{about}</span>}
                    </span>
                    {sounding && <Wave />}
                    <span className="vs-tick" aria-hidden="true">
                      {on && <Icon name="check" />}
                    </span>
                  </button>
                  {failed === v.id && (
                    <p className="vs-fail" role="status">
                      {t("voice.sampleFailed")}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {matching.length > FIRST && (
            <button type="button" className="vs-more" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? t("voiceSetup.showFewer") : t("voiceSetup.showAll", { n: matching.length })}
              <Icon name={all ? "up" : "down"} />
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** A small moving sound wave beside the voice whose sample is playing. */
function Wave() {
  return (
    <span className="vs-wave" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => (
        <span key={i} />
      ))}
    </span>
  );
}
