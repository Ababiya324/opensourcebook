/**
 * An API key the person pasted into Open Sourcebook (OpenRouter, DeepSeek, OpenAI, Anthropic and the other providers
 * below), for the chat and for making things. Unlike a subscription login, which stays with each agent, an API key is
 * meant for programs: the person gives it to Open Sourcebook, which keeps it in a file only they can read and sends it
 * only to that provider.
 *
 * The turns run through OpenCode, which Open Sourcebook installs into its own folder (the launcher, `cli/apikey.ts`),
 * never onto the PATH and never over the person's own OpenCode: its settings, its sign-ins and its cache live in a
 * folder of Open Sourcebook's (`XDG_*`), so nothing of the person's own OpenCode is read or changed. Each turn gets the
 * key as the provider's own environment variable and only that provider turned on (`enabled_providers`), and is boxed
 * in exactly as OpenCode's own adapter is (`./opencode.ts`): on a Mac a piece of work's folder gets its shell, files and
 * web inside this Mac's sandbox, which opens the installed program and its own files in the key folder and leaves
 * `key.json` shut; elsewhere its file tools only. The key itself is in the turn's environment, as OpenCode needs it. On screen it is "API key"; OpenCode is named only where a
 * person opens the details. Its efforts are OpenCode's (a variant of the model), and its own tool calls in a folder go
 * to the log the same way.
 *
 * Where everything is: one folder the launcher names (`OPENSOURCEBOOK_KEY_HOME`), holding `key.json` (the provider and
 * the key, mode 0600), `opencode/` (the installed program) and `opencode/home/` (its own files).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { marks } from "./marks.ts";
import { firstLine, Remembered } from "./process.ts";
import { boxForPlatform, type Box } from "../box.ts";
import { OPENCODE_EFFORTS, openCodeModelLines, runOpenCode } from "./opencode.ts";
import type { AgentAdapter, AgentInfo, AgentModel, RunningTurn, TurnSpec } from "./types.ts";

/** A provider a pasted key can be for: its id in OpenCode, its name on screen, the variable its key goes in, and where to get one. */
export interface KeyProvider {
  id: string;
  label: string;
  /** The environment variable OpenCode reads the key from; none for models that need no key. */
  env?: string;
  /** The provider's own page for making a key. */
  keyUrl?: string;
}

/**
 * The providers offered, most asked for first. A new one is one line: OpenCode's id for it and the variable it reads.
 * The last needs no key at all: OpenCode's own free models, to try Open Sourcebook before getting a key.
 */
export const KEY_PROVIDERS: readonly KeyProvider[] = [
  { id: "openrouter", label: "OpenRouter", env: "OPENROUTER_API_KEY", keyUrl: "https://openrouter.ai/settings/keys" },
  { id: "deepseek", label: "DeepSeek", env: "DEEPSEEK_API_KEY", keyUrl: "https://platform.deepseek.com/api_keys" },
  { id: "openai", label: "OpenAI", env: "OPENAI_API_KEY", keyUrl: "https://platform.openai.com/api-keys" },
  { id: "anthropic", label: "Anthropic", env: "ANTHROPIC_API_KEY", keyUrl: "https://console.anthropic.com/settings/keys" },
  { id: "google", label: "Google Gemini", env: "GOOGLE_GENERATIVE_AI_API_KEY", keyUrl: "https://aistudio.google.com/apikey" },
  { id: "mistral", label: "Mistral", env: "MISTRAL_API_KEY", keyUrl: "https://console.mistral.ai/api-keys" },
  { id: "groq", label: "Groq", env: "GROQ_API_KEY", keyUrl: "https://console.groq.com/keys" },
  { id: "xai", label: "xAI", env: "XAI_API_KEY", keyUrl: "https://console.x.ai" },
  { id: "opencode", label: "Free models to try (no key)" },
];

/** The OpenCode Open Sourcebook installs for keys: the npm package and the version its settings are written for. */
export const OPENCODE_PACKAGE = { name: "@opencode/cli", version: "2.4.5" } as const;

/** Where things are in the key folder. */
export const keyFile = (home: string) => join(home, "key.json");
export const openCodeFolder = (home: string) => join(home, "opencode");
/** The program itself, the same file name on every system (the package's own `bin`). */
export const openCodeBin = (home: string) => join(openCodeFolder(home), "node_modules", ...OPENCODE_PACKAGE.name.split("/"), "bin", "opencode.exe");
/** OpenCode's own settings, sign-ins and cache for Open Sourcebook's runs, apart from the person's own OpenCode. */
export const openCodeHome = (home: string) => join(openCodeFolder(home), "home");

/** The version installed in the key folder, from its package; undefined when none is. */
export function installedOpenCode(home: string): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(join(openCodeFolder(home), "node_modules", ...OPENCODE_PACKAGE.name.split("/"), "package.json"), "utf8")) as { version?: unknown };
    return typeof pkg.version === "string" && existsSync(openCodeBin(home)) ? pkg.version : undefined;
  } catch {
    return undefined;
  }
}

/** The key the person saved: its provider and the key itself (none for a provider that needs no key). */
export interface SavedKey {
  provider: string;
  key?: string;
}

/** The saved key, when there is one for a provider on the list. Never logged. */
export function readSavedKey(home: string): SavedKey | undefined {
  try {
    const saved = JSON.parse(readFileSync(keyFile(home), "utf8")) as { provider?: unknown; key?: unknown };
    const provider = KEY_PROVIDERS.find((p) => p.id === saved.provider);
    if (!provider) return undefined;
    if (provider.env) return typeof saved.key === "string" && saved.key.trim() ? { provider: provider.id, key: saved.key.trim() } : undefined;
    return { provider: provider.id };
  } catch {
    return undefined;
  }
}

/** The environment a run of OpenCode gets for a saved key: its own folders, and the key in its provider's variable. */
export function keyEnv(home: string, saved: SavedKey): NodeJS.ProcessEnv {
  const own = openCodeHome(home);
  const provider = KEY_PROVIDERS.find((p) => p.id === saved.provider);
  return {
    XDG_CONFIG_HOME: join(own, "config"),
    XDG_DATA_HOME: join(own, "data"),
    XDG_CACHE_HOME: join(own, "cache"),
    XDG_STATE_HOME: join(own, "state"),
    ...(provider?.env && saved.key ? { [provider.env]: saved.key } : {}),
  };
}

/** Only the key's provider is turned on, so no other key or login is ever tried. */
export const keyConfig = (saved: SavedKey) => ({ enabled_providers: [saved.provider] });

/**
 * A model's id for a pick: letters, digits, `.`, `_` and `-` only, at most 64 (a provider's model names hold `/`, `:`
 * and `~`). The adapter keeps which name each id stands for, so nothing has to be read back from the id.
 */
export function keyModelId(name: string): string {
  return name.replace(/[^a-z0-9._-]+/gi, "_").replace(/^[^a-z0-9]+/i, "").slice(0, 64);
}

/** The models of a provider from `opencode models` (`provider/model` a line): ids for picks, and the name each stands for. */
export function readKeyModels(lines: string[], provider: string): { models: AgentModel[]; names: Map<string, string> } {
  const names = new Map<string, string>();
  const models: AgentModel[] = [];
  for (const line of lines) {
    const name = line.trim();
    if (!name.startsWith(`${provider}/`) || /\s/.test(name)) continue;
    const model = name.slice(provider.length + 1);
    const id = keyModelId(model);
    if (!id || names.has(id)) continue;
    names.set(id, name);
    models.push({ id, label: model.replace(/^~/, "") });
  }
  return { models, names };
}

export const NO_KEY_HOME = "An API key is set up from Open Sourcebook's own window: start it the usual way.";
export const NO_KEY = "Paste an API key to use it.";
export const SETTING_UP = "Getting ready to use your key. The first time takes a minute or two.";

export interface ApiKeyOptions {
  /** The key folder the launcher made (`OPENSOURCEBOOK_KEY_HOME`); none when the connector runs alone. */
  home?: string;
  /** For tests: the program to run instead of the installed one. */
  bin?: string;
  /** The sandbox a full folder is held by; this computer's own by default, `null` for none. Only changed by tests. */
  box?: Box | null;
}

export const KEY_FILES = "Works in each piece of work's own folder with its file tools only (read, write, search), on your key: no shell or web of its own.";
export const KEY_OPEN = "Works in each piece of work's own folder with its own shell, files and web, on your key, with nothing holding it to that folder: you turned this on.";
export const KEY_OWN = "Works in each piece of work's own folder with its own shell, files and web, on your key, held to that folder by this Mac's own sandbox.";

export function apiKeyAdapter(options: ApiKeyOptions = {}): AgentAdapter {
  const home = options.home;
  const bin = () => options.bin ?? (home ? openCodeBin(home) : "opencode");
  const box = options.box === undefined ? boxForPlatform() : (options.box ?? undefined);
  // The model list, asked again when the key changes, and at most every five minutes.
  const catalog = new Remembered<{ models: AgentModel[]; names: Map<string, string> }>(5 * 60_000);
  let catalogFor = "";
  const models = async (saved: SavedKey) => {
    const tag = createHash("sha256").update(`${saved.provider}\n${saved.key ?? ""}`).digest("hex");
    if (tag !== catalogFor) {
      catalogFor = tag;
      catalog.clear();
    }
    const list = await catalog.get(async () => {
      const { lines, code } = await openCodeModelLines(bin(), { ...keyEnv(home!, saved), OPENCODE_CONFIG_CONTENT: JSON.stringify(keyConfig(saved)) });
      return code === 0 ? readKeyModels(lines, saved.provider) : { models: [], names: new Map<string, string>() };
    });
    // A list that came back empty (its catalog still loading, no network) is asked for again next time.
    if (list.models.length === 0) catalog.clear();
    return list;
  };
  return {
    id: "apikey",
    label: "API key",
    mark: marks.key,
    takesKey: true,
    // Pictures and kept sessions as OpenCode has them; its sessions live in Open Sourcebook's own folder for it.
    images: true,
    sessions: true,
    // The same as OpenCode's, which runs its turns: none by default, a variant of the model only when one is picked.
    efforts: OPENCODE_EFFORTS,
    filesOnly: { note: KEY_FILES },
    // As OpenCode's own adapter: everything where this computer has a sandbox to hold it in.
    ...(box ? { ownLock: { note: KEY_OWN, box: true } } : {}),
    // Where there is no box, everything only when the person turns it on, with nothing holding it (as OpenCode's own).
    open: { note: KEY_OPEN },
    async info(): Promise<AgentInfo> {
      if (!home) return { installed: false, unavailable: NO_KEY_HOME };
      const saved = readSavedKey(home);
      if (!saved) return { installed: false, unavailable: NO_KEY };
      const version = await firstLine(bin(), ["--version"]);
      if (version.missing || !version.text) return { installed: false, unavailable: SETTING_UP };
      const label = KEY_PROVIDERS.find((p) => p.id === saved.provider)!.label;
      const list = await models(saved);
      return {
        installed: true,
        note: saved.key ? `Answers with your ${label} key, sent only to ${label}.` : "Answers with free models that need no key. Their makers may keep what you send.",
        ...(list.models.length ? { models: list.models } : {}),
      };
    },
    run(spec: TurnSpec): RunningTurn {
      const saved = home ? readSavedKey(home) : undefined;
      if (!home || !saved) return { done: Promise.resolve({ ok: false, problem: "agentSignedOut", detail: "no API key is saved" }), kill: () => undefined };
      const turn = (name: string | undefined) => runOpenCode(bin(), spec, { env: keyEnv(home, saved), config: keyConfig(saved), ...(name ? { model: name } : {}), ...(saved.key ? { hide: [saved.key] } : {}), unnamed: true, ...(box ? { box } : {}), reads: [openCodeFolder(home)] });
      if (!spec.model) return turn(undefined);
      // The pick names a model by its id; the name OpenCode takes is the one the list said it stands for.
      let current: RunningTurn | undefined;
      let killed = false;
      const done = models(saved).then((list) => {
        if (killed) return { ok: false, problem: "stopped" as const };
        const name = list.names.get(spec.model!);
        if (!name) return { ok: false, problem: "error" as const, detail: `the model ${spec.model} is not on this key's list`, said: "That model isn't offered on your key. Pick another one." };
        current = turn(name);
        return current.done;
      });
      return {
        done,
        kill() {
          killed = true;
          current?.kill();
        },
      };
    },
  };
}
