import { useId } from "react";
import { THEME_CHOICES, useTheme } from "../../design/theme";
import { SectionHead } from "./SectionHead";
import { LanguageChoice } from "../../app/LanguageChoice";
import { t } from "../../strings";

/** Settings › Appearance: the theme, each choice drawn as a small picture of itself, and the language when there is more than one. */
export function AppearanceSettings() {
  const heading = useId();
  const label = useId();
  const [theme, setTheme] = useTheme();
  return (
    <section className="sx-sec" aria-labelledby={heading}>
      <SectionHead id={heading} title={t("settings.appearance")} />
      <div className="card sx-card">
        <span className="sx-lbl" id={label}>
          {t("appearanceSettings.theme")}
        </span>
        <div className="sx-themes" role="radiogroup" aria-labelledby={label}>
          {THEME_CHOICES.map((c) => (
            <button key={c.value} type="button" role="radio" aria-checked={c.value === theme} className={c.value === theme ? "on" : ""} onClick={() => setTheme(c.value)}>
              <span className={`sx-swatch ${c.value}`} aria-hidden="true" />
              <b>{c.label}</b>
            </button>
          ))}
        </div>
        <p className="setnote">{t("appearanceSettings.note")}</p>
        <LanguageChoice />
      </div>
    </section>
  );
}
