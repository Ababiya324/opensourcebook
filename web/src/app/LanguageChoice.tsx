import { useId } from "react";
import { Icon } from "../design/Icon";
import { useNarrow } from "../screens/settings/useNarrow";
import { LANGUAGES, setLanguage, t, useLanguage } from "../strings";

/** A globe, drawn here as the shared icon set has none. */
function Globe() {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9s1.3-6.5 3.8-9z" />
    </svg>
  );
}

/**
 * The language the app shows, each listed by its own name, in a box of its own. Shown only when there is more than one
 * to pick. On a phone the languages are a list to tap; elsewhere one select.
 */
export function LanguageChoice() {
  const id = useId();
  const current = useLanguage();
  const narrow = useNarrow();
  const codes = Object.keys(LANGUAGES);
  if (codes.length < 2) return null;
  return (
    <div className="card sx-card sx-lang">
      <span className="sx-lang-tile" aria-hidden="true">
        <Globe />
      </span>
      {narrow ? (
        <div className="sx-lang-main">
          <span className="sx-lbl" id={id}>
            {t("appearanceSettings.language")}
          </span>
          <div className="sx-lang-list" role="radiogroup" aria-labelledby={id}>
            {codes.map((code) => (
              <label key={code} lang={code} className={code === current ? "on" : ""}>
                <span>{LANGUAGES[code]!.name}</span>
                <input type="radio" name={id} value={code} checked={code === current} onChange={() => setLanguage(code)} />
              </label>
            ))}
          </div>
        </div>
      ) : (
        <label className="sx-lang-main" htmlFor={id}>
          <span className="sx-lbl">{t("appearanceSettings.language")}</span>
          <span className="sx-select">
            <select id={id} value={current} onChange={(e) => setLanguage(e.target.value)}>
              {codes.map((code) => (
                <option key={code} value={code} lang={code}>
                  {LANGUAGES[code]!.name}
                </option>
              ))}
            </select>
            <Icon name="down" />
          </span>
        </label>
      )}
    </div>
  );
}
