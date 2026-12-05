import { useId } from "react";
import { LANGUAGES, setLanguage, t, useLanguage } from "../strings";

/** The language the app shows, each listed by its own name. Shown only when there is more than one to pick. */
export function LanguageChoice() {
  const id = useId();
  const current = useLanguage();
  const codes = Object.keys(LANGUAGES);
  if (codes.length < 2) return null;
  return (
    <label className="sx-lang" htmlFor={id}>
      <span className="sx-lbl">{t("appearanceSettings.language")}</span>
      <select id={id} value={current} onChange={(e) => setLanguage(e.target.value)}>
        {codes.map((code) => (
          <option key={code} value={code} lang={code}>
            {LANGUAGES[code]!.name}
          </option>
        ))}
      </select>
    </label>
  );
}
