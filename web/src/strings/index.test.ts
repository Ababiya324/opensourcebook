import { describe, expect, it } from "vitest";
import { LANGUAGES, language, pickLanguage, setLanguage, t } from "./index";
import { en } from "./en";

describe("strings", () => {
  it("picks a saved language, then the browser's, then English", () => {
    expect(pickLanguage(null, [])).toBe("en");
    expect(pickLanguage("xx", ["en-GB"])).toBe("en");
    expect(pickLanguage(undefined, ["zz-ZZ"])).toBe("en");
  });

  it("falls back to English for a key a translation leaves out, and fills in {name}", () => {
    const section = Object.keys(en)[0] as keyof typeof en;
    const name = Object.keys(en[section])[0]!;
    const english = (en[section] as Record<string, string>)[name]!;
    LANGUAGES.test = { name: "Test", strings: {} };
    setLanguage("test");
    expect(language()).toBe("test");
    expect(t(`${section}.${name}` as never)).toBe(english);
    setLanguage("en");
    delete LANGUAGES.test;
  });

  it("uses a translation's words when it has them", () => {
    LANGUAGES.test = { name: "Test", strings: { app: { appName: "Hola {who}" } } as never };
    setLanguage("test");
    expect(t("app.appName" as never, { who: "Ana" })).toBe("Hola Ana");
    setLanguage("en");
    delete LANGUAGES.test;
  });

  it("keeps every English value a non-empty string", () => {
    for (const [section, words] of Object.entries(en)) {
      for (const [name, value] of Object.entries(words)) {
        expect(typeof value, `${section}.${name}`).toBe("string");
        expect((value as string).length, `${section}.${name}`).toBeGreaterThan(0);
      }
    }
  });
});
