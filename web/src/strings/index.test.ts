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

  it("offers Brazilian Portuguese and French", () => {
    expect(pickLanguage(null, ["pt-BR"])).toBe("pt-BR");
    expect(pickLanguage(null, ["fr-FR"])).toBe("fr");
  });

  it("gives every translation only keys English has, with the same {placeholders} and no long dashes", () => {
    const english = en as Record<string, Record<string, string>>;
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const [code, { strings }] of Object.entries(LANGUAGES)) {
      if (code === "en") continue;
      for (const [section, words] of Object.entries(strings as Record<string, Record<string, string>>)) {
        for (const [name, value] of Object.entries(words)) {
          const key = `${code} ${section}.${name}`;
          expect(english[section]?.[name], key).toBeTypeOf("string");
          expect(value.length, key).toBeGreaterThan(0);
          expect(holes(value), key).toBe(holes(english[section]![name]!));
          expect(value, key).not.toMatch(/[\u2013\u2014]/);
        }
      }
    }
  });
});
