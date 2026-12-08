/**
 * Whether an agent's own sign-in is there, for an agent with no command that says so: a file of its own that exists and
 * is not empty, an environment variable that is set, a name given a value in a `.env` file, or a setting that says which
 * way it signs in. Each answer is yes or no and nothing else: a value is looked at only to see that it is not empty, and
 * is never kept, returned, logged or passed on. What the agent signs in with stays its own.
 */
import { readFileSync, statSync } from "node:fs";

/** A file that exists and holds something. */
export function filled(path: string): boolean {
  try {
    const stat = statSync(path);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

/** The first of `paths` that is a file, as a program that reads the first one it finds would. */
export function firstFile(paths: readonly string[]): string | undefined {
  return paths.find((path) => {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  });
}

/** An environment variable that is set to something other than blanks. */
export function envSet(name: string, env: NodeJS.ProcessEnv): boolean {
  return (env[name] ?? "").trim().length > 0;
}

/** How much of a `.env` file is looked at; one with a sign-in in it is a few lines. */
const ENV_FILE_MAX = 256 * 1024;

/** Whether a `.env` file gives `name` a value that is not empty (`NAME=value`, `export NAME=value`, quoted or not). */
export function envFileSets(path: string, name: string): boolean {
  let text: string;
  try {
    if (statSync(path).size > ENV_FILE_MAX) return false;
    text = readFileSync(path, "utf8");
  } catch {
    return false;
  }
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Within one line only: a name with nothing after its `=` is empty, never the next line's value.
  const line = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${escaped}[ \\t]*=[ \\t]*(.*)$`, "m");
  const found = line.exec(text);
  if (!found) return false;
  const value = found[1]!.replace(/(^|[ \t]+)#.*$/, "").trim().replace(/^(['"])(.*)\1$/, "$2").trim();
  return value.length > 0;
}

/** What a JSON settings file holds: its contents, or that it is not there, or that it could not be read as JSON. */
export type Settings = { read: Record<string, unknown> } | { missing: true } | { broken: true };

/** How much of a settings file is read. */
const SETTINGS_MAX = 4 * 1024 * 1024;

/** A JSON settings file of an agent's, with whole-line `//` comments allowed as some agents allow them. */
export function readSettings(path: string): Settings {
  let text: string;
  try {
    if (statSync(path).size > SETTINGS_MAX) return { broken: true };
    text = readFileSync(path, "utf8");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? { missing: true } : { broken: true };
  }
  if (!text.trim()) return { read: {} };
  for (const candidate of [text, text.replace(/^\s*\/\/.*$/gm, "")]) {
    try {
      const value: unknown = JSON.parse(candidate);
      return value && typeof value === "object" && !Array.isArray(value) ? { read: value as Record<string, unknown> } : { broken: true };
    } catch {
      // Try again without comments, then give up.
    }
  }
  return { broken: true };
}

/** The value at `path` in a settings object, when every step on the way is an object. */
export function setting(root: Record<string, unknown>, path: readonly string[]): unknown {
  let at: unknown = root;
  for (const key of path) {
    if (!at || typeof at !== "object" || Array.isArray(at) || !Object.hasOwn(at, key)) return undefined;
    at = (at as Record<string, unknown>)[key];
  }
  return at;
}

/** A setting that is a string with something in it, trimmed; undefined otherwise. */
export function textSetting(root: Record<string, unknown>, path: readonly string[]): string | undefined {
  const value = setting(root, path);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** How an agent can answer, as far as its sign-in can be told without reading it out (`AgentInfo.signedIn`, `AgentInfo.apiKey`). */
export interface SignInFound {
  signedIn?: boolean;
  apiKey?: boolean;
}
