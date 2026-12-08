import type { ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { useAppData } from "../app/context";
import { useLoad } from "../app/useLoad";
import { useTitle } from "../app/useTitle";
import { Icon } from "../design/Icon";
import { THEME_CHOICES, useTheme } from "../design/theme";
import { usable } from "../project/providers";
import { reminderState } from "../app/reminders";
import { updateFailed, updateShown, useUpdates } from "../app/updatesSource";
import { AdvancedSettings } from "./settings/AdvancedSettings";
import { AppearanceSettings } from "./settings/AppearanceSettings";
import { BackupsSection } from "./settings/BackupsSection";
import { MakersPhoneList, MakersSettings } from "./settings/MakersSettings";
import { LibrarySection } from "./settings/LibrarySection";
import { PhoneSection } from "./settings/PhoneSection";
import { ProvidersSection } from "./settings/ProvidersSection";
import { RemindersSection } from "./settings/RemindersSection";
import { UpdatesSection } from "./settings/UpdatesSection";
import { useNarrow } from "./settings/useNarrow";
import { VideosSettings } from "./settings/VideosSettings";
import { VoiceSettings } from "./settings/VoiceSettings";
import { t } from "../strings";
import "./settings.css";

/** Settings' sections, in order; each opens at `/settings#<id>`. Advanced sits apart at the end. */
const SECTIONS = [
  { id: "makers", label: () => t("settings.makers"), view: () => <MakersSettings /> },
  { id: "providers", label: () => t("settings.providers"), view: () => <ProvidersSection /> },
  { id: "voice", label: () => t("settings.voice"), view: () => <VoiceSettings /> },
  { id: "videos", label: () => t("settings.videos"), view: () => <VideosSettings /> },
  { id: "library", label: () => t("settings.library"), view: () => <LibrarySection /> },
  { id: "backups", label: () => t("settings.backups"), view: () => <BackupsSection /> },
  { id: "phone", label: () => t("settings.phone"), view: () => <PhoneSection /> },
  { id: "reminders", label: () => t("settings.reminders"), view: () => <RemindersSection /> },
  { id: "appearance", label: () => t("settings.appearance"), view: () => <AppearanceSettings /> },
  { id: "updates", label: () => t("settings.updates"), view: () => <UpdatesSection /> },
  { id: "advanced", label: () => t("settings.advanced"), view: () => <AdvancedSettings /> },
] as const satisfies ReadonlyArray<{ id: string; label: () => string; view: () => ReactNode }>;

type SectionId = (typeof SECTIONS)[number]["id"];

/** The section a link asks for: its hash, or Providers for an older `?provider=` link. */
function sectionOf(hash: string, params: URLSearchParams): SectionId | undefined {
  const id = hash.replace(/^#/, "");
  const found = SECTIONS.find((s) => s.id === id);
  if (found) return found.id;
  return params.has("provider") ? "providers" : undefined;
}

/**
 * One Settings page: the sections on the left and the chosen one beside
 * them. On a phone it is a list that opens each section on its own page.
 * No spend is shown anywhere (docs/DECISIONS.md #45); the engine still
 * records it.
 */
export function Settings() {
  const { hash } = useLocation();
  const [params] = useSearchParams();
  const narrow = useNarrow();
  const asked = sectionOf(hash, params);
  const current = SECTIONS.find((s) => s.id === (asked ?? "makers"))!;
  useTitle(asked && asked !== "makers" ? t("settings.sectionTitle", { section: current.label() }) : t("settings.title"));

  if (narrow && (asked === undefined || asked === "makers")) return <PhoneIndex />;
  if (narrow) {
    return (
      <div className="settings sx narrow">
        <Link className="sx-back" to="/settings" aria-label={t("settings.backToSettings")}>
          <Icon name="chev-l" />
          {t("settings.title")}
        </Link>
        <div className="sx-main">{current.view()}</div>
      </div>
    );
  }
  return (
    <div className="settings sx">
      <aside className="sx-side">
        <h1>{t("settings.title")}</h1>
        <nav aria-label={t("settings.sectionsNav")}>
          {SECTIONS.map((s) => (
            <Link key={s.id} to={{ hash: `#${s.id}` }} className={`${s.id === current.id ? "on" : ""}${s.id === "advanced" ? " apart" : ""}`} aria-current={s.id === current.id ? "page" : undefined}>
              {s.label()}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="sx-main">{current.view()}</div>
    </div>
  );
}

/** Settings on a phone: What makes what as a list, then every other section with its state in a word. */
function PhoneIndex() {
  const { client, providers } = useAppData();
  const voice = useLoad(() => client.voice(), [client]);
  const phone = useLoad(() => client.phone(), [client]);
  const [theme] = useTheme();
  const updates = useUpdates();
  const ready = providers?.providers.filter(usable).length;
  const service = voice.data?.service ? voice.data.services.find((s) => s.id === voice.data?.service) : undefined;
  const words: Partial<Record<SectionId, { text: string; warn?: boolean }>> = {
    ...(ready !== undefined ? { providers: { text: t("settings.ready", { n: ready }), ...(ready === 0 ? { warn: true } : {}) } } : {}),
    ...(voice.data ? { voice: service ? { text: service.label } : { text: t("settings.notSetUp"), warn: true } } : {}),
    ...(phone.data ? { phone: { text: phone.data.on ? t("settings.listening") : t("settings.off") } } : {}),
    reminders: { text: { on: t("settings.on"), off: t("settings.off"), blocked: t("settings.blocked"), unsupported: t("settings.notOnThisBrowser") }[reminderState()] },
    appearance: { text: THEME_CHOICES.find((c) => c.value === theme)?.label ?? "" },
    ...(updates.view
      ? {
          updates: updateFailed(updates.view)
            ? { text: t("settings.updateFailed"), warn: true }
            : { text: updateShown(updates.view) ? t("settings.updateAvailable") : updates.view.current },
        }
      : {}),
  };
  return (
    <div className="settings sxp">
      <header className="sxp-top">
        <Link className="ib" to="/" aria-label={t("settings.back")}>
          <Icon name="chev-l" />
        </Link>
        <h1>{t("settings.title")}</h1>
      </header>
      <MakersPhoneList />
      <section className="sxp-group" aria-label={t("settings.more")}>
        <div className="sxp-gh">
          <h2>{t("settings.more")}</h2>
        </div>
        <ul className="sxp-list">
          {SECTIONS.filter((s) => s.id !== "makers").map((s) => {
            const w = words[s.id];
            return (
              <li key={s.id}>
                <Link className="sxp-row" to={{ hash: `#${s.id}` }}>
                  <span className="sxp-name">{s.label()}</span>
                  {w && <span className={`sxp-word${w.warn ? " warn" : ""}`}>{w.text}</span>}
                  <Icon name="chev-r" className="ico sxp-chev" />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
