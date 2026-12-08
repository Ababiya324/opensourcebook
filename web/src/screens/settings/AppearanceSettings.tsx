import { useId, useRef, type KeyboardEvent } from "react";
import { THEME_CHOICES, useTheme } from "../../design/theme";
import { SectionHead } from "./SectionHead";
import { LanguageChoice } from "../../app/LanguageChoice";
import { t } from "../../strings";

const NEXT: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** Settings › Appearance: the theme, each choice drawn as a small picture of itself, and the language when there is more than one. */
export function AppearanceSettings() {
  const heading = useId();
  const label = useId();
  const [theme, setTheme] = useTheme();
  const group = useRef<HTMLDivElement>(null);
  const at = Math.max(0, THEME_CHOICES.findIndex((c) => c.value === theme));

  // A radio group: one stop for Tab, the arrows move to the next choice and pick it.
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const step = NEXT[e.key];
    if (!step) return;
    e.preventDefault();
    const to = (at + step + THEME_CHOICES.length) % THEME_CHOICES.length;
    setTheme(THEME_CHOICES[to]!.value);
    group.current?.querySelectorAll<HTMLButtonElement>("[role=radio]")[to]?.focus();
  }

  return (
    <section className="sx-sec" aria-labelledby={heading}>
      <SectionHead id={heading} title={t("settings.appearance")} />
      <div className="card sx-card">
        <span className="sx-lbl" id={label}>
          {t("appearanceSettings.theme")}
        </span>
        <div className="sx-themes" role="radiogroup" aria-labelledby={label} ref={group} onKeyDown={onKey}>
          {THEME_CHOICES.map((c, i) => (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={c.value === theme}
              tabIndex={i === at ? 0 : -1}
              className={c.value === theme ? "on" : ""}
              onClick={() => setTheme(c.value)}
            >
              <span className={`sx-swatch ${c.value}`} aria-hidden="true" />
              <b>{c.label}</b>
            </button>
          ))}
        </div>
        <p className="setnote">{t("appearanceSettings.note")}</p>
      </div>
      <LanguageChoice />
    </section>
  );
}
