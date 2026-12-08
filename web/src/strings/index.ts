/**
 * The words on screen, in every language Open Sourcebook has been translated into.
 *
 * English (`en.ts`) is the full list. A translation is a copy of it with the words translated
 * (`<code>.ts`), registered once in `LANGUAGES` below. A key a translation leaves out shows in English.
 * How to add a language is in `docs/TRANSLATING.md`.
 */
import { useSyncExternalStore } from "react";
import { en } from "./en";
import { fr } from "./fr";
import { ptBR } from "./pt-BR";

type English = typeof en;
type Section = keyof English;

/** A translation: the same sections and keys as English; any of them may be left out. */
export type Translation = { [S in Section]?: { [K in keyof English[S]]?: string } };

/** Every language the app can show, by its code (`en`, `fr`, `pt-BR`). One line per language. */
export const LANGUAGES: Record<string, { name: string; strings: Translation }> = {
  en: { name: "English", strings: en },
  fr: { name: "Français", strings: fr },
  "pt-BR": { name: "Português (Brasil)", strings: ptBR },
};

/** A key into the strings, `"<section>.<name>"`, checked against the English file. */
export type StringKey = { [S in Section]: `${S}.${Extract<keyof English[S], string>}` }[Section];

const STORED = "osb.language";

/** The language to show: the one picked and saved, else the browser's, else English. */
export function pickLanguage(stored: string | null | undefined, browser: readonly string[]): string {
  for (const want of [stored, ...browser]) {
    if (!want) continue;
    if (LANGUAGES[want]) return want;
    const base = want.split("-")[0]!;
    if (LANGUAGES[base]) return base;
  }
  return "en";
}

function readStored(): string | null {
  try {
    return globalThis.localStorage?.getItem(STORED) ?? null;
  } catch {
    return null;
  }
}

let current = pickLanguage(readStored(), globalThis.navigator?.languages ?? []);

/** The language shown now. */
export function language(): string {
  return current;
}

const listeners = new Set<() => void>();

/** The language shown now, kept current in a component: it renders again when the language changes. */
export function useLanguage(): string {
  return useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    language,
  );
}

/** Show another language at once, and remember it. */
export function setLanguage(code: string): void {
  current = LANGUAGES[code] ? code : "en";
  if (globalThis.document) document.documentElement.lang = current;
  for (const changed of listeners) changed();
  try {
    globalThis.localStorage?.setItem(STORED, current);
  } catch {
    // Storage may be off; the choice still holds until the page reloads.
  }
}

function lookup(code: string, key: string): string | undefined {
  const dot = key.indexOf(".");
  const section = LANGUAGES[code]?.strings[key.slice(0, dot) as Section] as Record<string, string | undefined> | undefined;
  return section?.[key.slice(dot + 1)];
}

/**
 * The words for a key in the language shown, in English when the translation has none.
 * Each `{name}` in the words is replaced by `vars.name`.
 */
export function t(key: StringKey, vars?: Record<string, string | number>): string {
  const words = lookup(current, key) ?? lookup("en", key) ?? key;
  if (!vars) return words;
  return words.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}
