/**
 * An API key the person pastes into the app (Settings › Providers, or the first setup), and the OpenCode it runs
 * through, installed by Open Sourcebook into its own folder: no terminal, nothing on the PATH, and the person's own
 * OpenCode, if they have one, left alone. The connector's API key provider reads both from the same folder at each turn
 * (services/agent-connector/src/agents/apikey.ts, which also holds the list of providers and the version installed).
 *
 * The key is kept in `<state>/api-key/key.json`, readable only by the person (0600, in a 0700 folder), never in git,
 * never printed or logged, and never sent anywhere by the launcher: only OpenCode sends it, to that provider. What the
 * app is told back is which provider it is for, never the key.
 *
 *   GET    /launcher/api-key            { providers, saved?, setup, runner }
 *   POST   /launcher/api-key            { provider, key? }: keeps it, and installs OpenCode when it is not there yet
 *   DELETE /launcher/api-key            forgets the key
 *   POST   /launcher/api-key/install    installs OpenCode again (after a failed try)
 */
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openLog } from "./disk.ts";
import { pathToFileURL } from "node:url";
import { writePrivate } from "./secrets.ts";
import { withOwnNode, type InstallState } from "./voice.ts";

/** The folder inside the state folder that holds the key and its OpenCode (OPENSOURCEBOOK_KEY_HOME for the connector). */
export const keyHomeOf = (stateHome: string) => join(stateHome, "api-key");

/** What this needs of the connector's API key provider (services/agent-connector/src/agents/apikey.ts). */
export interface KeyModule {
  KEY_PROVIDERS: ReadonlyArray<{ id: string; label: string; env?: string; keyUrl?: string }>;
  OPENCODE_PACKAGE: { name: string; version: string };
  keyFile(home: string): string;
  openCodeFolder(home: string): string;
  installedOpenCode(home: string): string | undefined;
  readSavedKey(home: string): { provider: string; key?: string } | undefined;
}

/** The connector's own module, read from this copy of Open Sourcebook, so the list of providers is written once. */
export async function connectorKeys(root: string): Promise<KeyModule> {
  return (await import(pathToFileURL(join(root, "services", "agent-connector", "src", "agents", "apikey.ts")).href)) as KeyModule;
}

/** A key as people copy it: printable characters with no spaces, trimmed; long keys of any provider fit. */
const KEY = /^[\x21-\x7e]{8,1000}$/;

export class BadKey extends Error {}

export interface KeyView {
  /** The providers a key can be for, in the order offered; `needsKey` false for the free models that need none. */
  providers: Array<{ id: string; label: string; needsKey: boolean; keyUrl?: string }>;
  /** Which provider the saved key is for; never the key. */
  saved?: { provider: string; label: string };
  /** Installing what runs the key: idle, installing, done or failed. */
  setup: InstallState;
  /** What runs it, for the details a person may open: its name, the version installed, and the one Open Sourcebook installs. */
  runner: { name: string; version: string; installed?: string };
}

/**
 * Installs OpenCode's npm package at its pinned version into `folder` with the npm beside the Node running this, npm's
 * output to `log`. Resolves with whether it worked.
 */
export function installOpenCode(folder: string, pkg: { name: string; version: string }, log: string, options: { env?: NodeJS.ProcessEnv; npm?: string } = {}): Promise<boolean> {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  // A package of its own, so npm installs here and nowhere else.
  writeFileSync(join(folder, "package.json"), `${JSON.stringify({ name: "opensourcebook-opencode", private: true }, null, 2)}\n`);
  mkdirSync(join(log, ".."), { recursive: true });
  const out = openLog(log);
  const npm = options.npm ?? (process.platform === "win32" ? "npm.cmd" : "npm");
  const args = ["install", "--no-audit", "--no-fund", "--save-exact", `${pkg.name}@${pkg.version}`];
  return new Promise((resolve) => {
    const child = spawn(npm, args, { cwd: folder, env: withOwnNode(options.env ?? process.env), stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32", windowsHide: true });
    child.stdout.on("data", (chunk: Buffer) => out.write(chunk));
    child.stderr.on("data", (chunk: Buffer) => out.write(chunk));
    child.once("error", (error) => void out.end(`\n${error.message}\n`).then(() => resolve(false)));
    child.once("close", (code) => void out.end().then(() => resolve(code === 0)));
  });
}

export class ApiKeys {
  private setup: InstallState = { state: "idle" };
  private readonly o: { root: string; home: string; env?: NodeJS.ProcessEnv; npm?: string; module: () => Promise<KeyModule>; install?: typeof installOpenCode };

  /** `home` is the launcher's state folder; the key and its OpenCode go in `keyHomeOf(home)`. */
  constructor(options: { root: string; home: string; env?: NodeJS.ProcessEnv; npm?: string; module?: () => Promise<KeyModule>; install?: typeof installOpenCode }) {
    this.o = { ...options, module: options.module ?? (() => connectorKeys(options.root)) };
  }

  get folder(): string {
    return keyHomeOf(this.o.home);
  }

  async view(): Promise<KeyView> {
    const m = await this.o.module();
    const saved = m.readSavedKey(this.folder);
    const installed = m.installedOpenCode(this.folder);
    const label = saved ? m.KEY_PROVIDERS.find((p) => p.id === saved.provider)?.label : undefined;
    return {
      providers: m.KEY_PROVIDERS.map((p) => ({ id: p.id, label: p.label, needsKey: Boolean(p.env), ...(p.keyUrl ? { keyUrl: p.keyUrl } : {}) })),
      ...(saved && label ? { saved: { provider: saved.provider, label } } : {}),
      // Installed at the version Open Sourcebook asks for is done, whatever this run did.
      setup: this.setup.state === "idle" && installed === m.OPENCODE_PACKAGE.version ? { state: "done" } : this.setup,
      runner: { name: "OpenCode", version: m.OPENCODE_PACKAGE.version, ...(installed ? { installed } : {}) },
    };
  }

  /** Keeps a key for a provider on the list (none for one that needs no key), then makes sure OpenCode is installed. */
  async save(body: unknown): Promise<KeyView> {
    const m = await this.o.module();
    const asked = typeof body === "object" && body !== null ? (body as { provider?: unknown; key?: unknown }) : {};
    const provider = m.KEY_PROVIDERS.find((p) => p.id === asked.provider);
    if (!provider) throw new BadKey("Pick who your key is from.");
    const key = typeof asked.key === "string" ? asked.key.trim() : "";
    if (provider.env && !KEY.test(key)) throw new BadKey(key ? "That doesn't look like a key. Copy it again from the provider's page, the whole of it." : "Paste your key first.");
    writePrivate(m.keyFile(this.folder), `${JSON.stringify(provider.env ? { provider: provider.id, key } : { provider: provider.id })}\n`);
    await this.settle();
    return this.view();
  }

  /** Forgets the key. What runs it stays installed, for the next key. */
  async remove(): Promise<KeyView> {
    const m = await this.o.module();
    rmSync(m.keyFile(this.folder), { force: true });
    return this.view();
  }

  /** Installs OpenCode when it is missing or not the version asked for, unless an install is under way. */
  async settle(force = false): Promise<void> {
    const m = await this.o.module();
    if (this.setup.state === "installing") return;
    if (!force && m.installedOpenCode(this.folder) === m.OPENCODE_PACKAGE.version) return;
    this.setup = { state: "installing", since: new Date().toISOString() };
    const log = join(this.o.home, "logs", "opencode-install.log");
    (this.o.install ?? installOpenCode)(m.openCodeFolder(this.folder), m.OPENCODE_PACKAGE, log, { ...(this.o.env ? { env: this.o.env } : {}), ...(this.o.npm ? { npm: this.o.npm } : {}) })
      .then((ok) => {
        this.setup = ok && m.installedOpenCode(this.folder) ? { state: "done" } : { state: "failed", message: `Setting up didn't finish. Check your internet connection and try again. What it said is in ${log}.` };
      })
      .catch((error: unknown) => {
        this.setup = { state: "failed", message: error instanceof Error ? error.message : String(error) };
      });
  }

  /** At a start: a key kept from before gets what runs it, as an update may ask for a newer version. */
  async start(): Promise<void> {
    const m = await this.o.module();
    if (m.readSavedKey(this.folder)) await this.settle();
  }
}
