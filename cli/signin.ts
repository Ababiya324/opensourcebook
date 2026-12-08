/**
 * Signing in to an agent from the setup screen's button. The launcher starts the agent's own sign-in, the unmodified
 * CLI as its adapter says, which opens the person's browser and ends once they have signed in there. An adapter says
 * it one of three ways: one command (`signInCommand`), several to pick from when the agent can use several accounts
 * (`signInChoices`, one button each), or its own Agent Client Protocol program and the id of its sign-in method there
 * (`signInAcp`), which the launcher asks to sign in and then stops. Open Sourcebook never reads, stores or passes on the
 * login (decision 68). Where the agent can say which accounts it has connected for each way, the launcher asks it, by
 * name only (`connectedAccounts`), so the page shows them and does not offer a sign-in that is already done; that answer
 * is kept a few seconds, and asked again once a sign-in ends. All it keeps is whether the sign-in ended well, whether the agent then says it is signed in
 * (asked the way the status check asks), the address the program printed for the browser, so a person whose browser
 * did not open can open it by hand, and a code the program printed for the person to enter on that page. The launcher
 * opens that address itself, once, for a program that only prints it. What the program says is otherwise never kept,
 * and it runs without the launcher's own tokens (the connector's `agentEnv`).
 */
import type { ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openInBrowser } from "./opener.ts";

/** How long the browser is waited for. */
const WAIT_MS = 10 * 60_000;
/** How long an agent's answer on which accounts it has connected is kept. */
const CONNECTED_MS = 10_000;
/** The Agent Client Protocol version the launcher speaks. */
const ACP_VERSION = 1;

/** An account the agent has connected, by name only, and whether it is the one in use when the agent says so. */
export interface ConnectedAccount {
  label?: string;
  active?: boolean;
}

/**
 * One way to sign in, of several, as the setup screen shows it. `connected`: the accounts the agent has connected for
 * it (empty when none); absent when that is not known.
 */
export interface SignInWay {
  id: string;
  label: string;
  connected?: ConnectedAccount[];
}

/** Why a sign-in did not finish, as a code the web app has its own words for. */
export type SignInFailure = "timeout" | "still-signed-out" | "not-installed" | "other";

/**
 * `system`: the launcher's own system (`process.platform`), so a page seen from a phone still says this computer's steps.
 * `lineOpensBrowser`: the agent's sign-in line, run in a terminal, opens the browser and ends by itself, as its one way
 * here does (its `signInCommand`, the same program); not said when it signs in some other way, which may ask there.
 */
export type SignInState = { agent: string; system: NodeJS.Platform; lineOpensBrowser?: true; choices?: SignInWay[] } & (
  | { state: "idle" }
  /** This agent's sign-in needs a terminal (it asks something there), so it has no button. */
  | { state: "unsupported" }
  /** `code`: what the program said to enter on the sign-in page; `choice`: the way picked, when there were several. */
  | { state: "waiting"; since: string; url?: string; code?: string; choice?: string }
  | { state: "done" }
  /** `message` says it in words (what an older web app shows); `kind` says it as a code. */
  | { state: "failed"; message: string; kind: SignInFailure }
);
type Own = SignInState extends infer S ? (S extends { state: string } ? Omit<S, "agent" | "system" | "choices"> : never) : never;

type Command = { bin: string; args: string[]; printsOnly?: boolean };
type Acp = { bin: string; args: string[]; methodId: string };

/** What this needs of an agent's adapter (services/agent-connector/src/agents/types.ts). */
export interface SignInAdapter {
  id: string;
  label: string;
  signIn?: string;
  signInCommand?: () => Command;
  signInChoices?: readonly { id: string; label: string; command: () => Command }[];
  signInAcp?: () => Acp;
  connectedAccounts?(): Promise<readonly { way: string; accounts: readonly ConnectedAccount[] }[] | undefined>;
  info(): Promise<{ installed: boolean; signedIn?: boolean; apiKey?: boolean; unavailable?: string }>;
}
/** The connector's way of running a program, with the environment it gives an agent. */
export interface SignInRunner {
  run(
    bin: string,
    args: string[],
    options: { env?: NodeJS.ProcessEnv; cwd?: string; keepStdin?: boolean; onLine?: (line: string) => void; onErrLine?: (line: string) => void },
  ): { child: ChildProcess; exited: Promise<{ code: number | null; stderr: string; missing: boolean }> };
  stop(child: ChildProcess): void;
  agentEnv(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
}
export interface SignInSource {
  adapter(id: string): SignInAdapter | undefined;
  runner: SignInRunner;
}

/** The connector's own registry and runner, read from this copy of Open Sourcebook, so nothing about an agent is written twice. */
export async function connectorSource(root: string, env: NodeJS.ProcessEnv): Promise<SignInSource> {
  const dir = join(root, "services", "agent-connector", "src", "agents");
  const registry = (await import(pathToFileURL(join(dir, "registry.ts")).href)) as {
    agentBins(env: NodeJS.ProcessEnv): Record<string, string | undefined>;
    createDefaultAgents(bins: Record<string, string | undefined>): { get(id: string): SignInAdapter | undefined };
  };
  const runner = (await import(pathToFileURL(join(dir, "process.ts")).href)) as SignInRunner;
  const agents = registry.createDefaultAgents(registry.agentBins(env));
  return { adapter: (id) => agents.get(id), runner };
}

/** A line as a terminal would show it, without its colours and cursor moves. */
const plain = (line: string) => line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\x1b\][^\x07]*\x07/g, "");

/** The first https address in a line the program printed, if it is one a browser can open. */
export function addressIn(line: string): string | undefined {
  const found = /https:\/\/[^\s"'<>)\]]+/.exec(plain(line))?.[0];
  if (!found || found.length > 2000) return undefined;
  try {
    return new URL(found).protocol === "https:" ? found : undefined;
  } catch {
    return undefined;
  }
}

/** The code a line tells the person to enter on the sign-in page ("Enter code: ABCD-1234"), if it says one. */
export function codeIn(line: string): string | undefined {
  return /\bcode:\s*([A-Za-z0-9]{3,12}(?:-[A-Za-z0-9]{3,12}){0,3})(?=$|[\s.,;)])/i.exec(plain(line))?.[1];
}

export class UnknownAgent extends Error {}
/** A sign-in asked for with no way picked, or one the agent does not offer, where it offers several. */
export class UnknownChoice extends Error {}

/** How one agent can be signed in to from here: its ways, each with what starts it. */
type Way = SignInWay & ({ kind: "command"; command: () => Command } | { kind: "acp"; acp: () => Acp });

/** What an adapter declares about signing in: enough to know its ways. */
type Declared = Pick<SignInAdapter, "label" | "signInCommand" | "signInChoices" | "signInAcp">;

function waysOf(adapter: Declared): Way[] {
  if (adapter.signInChoices?.length) return adapter.signInChoices.map((c) => ({ id: c.id, label: c.label, kind: "command", command: c.command }));
  if (adapter.signInCommand) return [{ id: "default", label: adapter.label, kind: "command", command: adapter.signInCommand }];
  if (adapter.signInAcp) return [{ id: "default", label: adapter.label, kind: "acp", acp: adapter.signInAcp }];
  return [];
}

/** True when the app can sign in to this agent from its button: the adapter declares at least one way. */
export const signsInFromApp = (adapter: Declared): boolean => waysOf(adapter).length > 0;

/** The sign-ins the launcher runs for the setup screen, one per agent at a time. */
export class AgentSignIns {
  private readonly states = new Map<string, Own>();
  /** Each agent's last answer on its connected accounts, and when it was asked. */
  private readonly connected = new Map<string, { at: number; answer: Promise<Map<string, ConnectedAccount[]> | undefined> }>();
  private readonly o: { root: string; env: NodeJS.ProcessEnv; platform: NodeJS.Platform; waitMs: number; source: () => Promise<SignInSource>; open: (url: string) => void };

  constructor(options: { root: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; waitMs?: number; source?: () => Promise<SignInSource>; open?: (url: string) => void }) {
    const env = options.env ?? process.env;
    this.o = {
      root: options.root,
      env,
      platform: options.platform ?? process.platform,
      waitMs: options.waitMs ?? WAIT_MS,
      source: options.source ?? (() => connectorSource(options.root, env)),
      open: options.open ?? ((url) => void openInBrowser(url)),
    };
  }

  private async adapter(id: string): Promise<{ adapter: SignInAdapter; source: SignInSource }> {
    const source = await this.o.source();
    const adapter = source.adapter(id);
    if (!adapter) throw new UnknownAgent(`"${id}" is not an agent Open Sourcebook knows.`);
    return { adapter, source };
  }

  /** What the agent has connected for each way, asked again after a short while; undefined when it can't say. */
  private connectedOf(id: string, adapter: SignInAdapter): Promise<Map<string, ConnectedAccount[]> | undefined> {
    if (!adapter.connectedAccounts) return Promise.resolve(undefined);
    const kept = this.connected.get(id);
    if (kept && Date.now() - kept.at < CONNECTED_MS) return kept.answer;
    const answer = adapter
      .connectedAccounts()
      .then((list) => (list ? new Map(list.map((w) => [w.way, w.accounts.map((a) => ({ ...(a.label ? { label: a.label } : {}), ...(typeof a.active === "boolean" ? { active: a.active } : {}) }))])) : undefined))
      .catch(() => undefined);
    this.connected.set(id, { at: Date.now(), answer });
    return answer;
  }

  private view(id: string, ways: Way[], own: Own, connected?: Map<string, ConnectedAccount[]>): SignInState {
    const choice = (w: Way): SignInWay => {
      const accounts = connected?.get(w.id);
      return { id: w.id, label: w.label, ...(accounts ? { connected: accounts } : {}) };
    };
    const choices = ways.length > 1 ? { choices: ways.map(choice) } : {};
    const browser = ways.length === 1 && ways[0]!.kind === "command" ? { lineOpensBrowser: true } : {};
    return { agent: id, system: this.o.platform, ...browser, ...choices, ...own } as SignInState;
  }

  async state(id: string): Promise<SignInState> {
    const { adapter } = await this.adapter(id);
    const ways = waysOf(adapter);
    if (!ways.length) return { agent: id, system: this.o.platform, state: "unsupported" };
    const own = this.states.get(id) ?? { state: "idle" };
    // Not asked while a sign-in waits for the browser: the page shows no ways then.
    const connected = ways.length > 1 && own.state !== "waiting" ? await this.connectedOf(id, adapter) : undefined;
    return this.view(id, ways, own, connected);
  }

  /**
   * Starts the agent's own sign-in unless one is waiting already; answers with where it stands. `choice` is the id of
   * the way picked, needed when the agent offers several.
   */
  async start(id: string, choice?: string): Promise<SignInState> {
    const { adapter, source } = await this.adapter(id);
    const ways = waysOf(adapter);
    if (!ways.length) return { agent: id, system: this.o.platform, state: "unsupported" };
    const now = this.states.get(id);
    if (now?.state === "waiting") return this.view(id, ways, now);
    const way = ways.length === 1 ? ways[0]! : ways.find((w) => w.id === choice);
    if (!way) throw new UnknownChoice(`Pick how to sign in to ${adapter.label}: ${ways.map((w) => w.label).join(", ")}.`);
    const fail = async (message: string, kind: SignInFailure): Promise<SignInState> => {
      this.states.set(id, { state: "failed", message, kind });
      return this.view(id, ways, { state: "failed", message, kind }, ways.length > 1 ? await this.connectedOf(id, adapter) : undefined);
    };
    const info = await adapter.info();
    if (!info.installed) return fail(`${adapter.label} isn't installed on this computer yet.`, "not-installed");
    const terminal = adapter.signIn ? ` You can run \`${adapter.signIn}\` in a terminal instead.` : "";
    const waiting: Own = { state: "waiting", since: new Date().toISOString(), ...(ways.length > 1 ? { choice: way.id } : {}) };
    this.states.set(id, waiting);

    const command = way.kind === "command" ? way.command() : undefined;
    // What the program prints on either stream is looked at for the page's address and a code to enter there, then dropped.
    let opened = false;
    const see = (line: string) => {
      const current = this.states.get(id);
      if (current?.state !== "waiting") return;
      const url = current.url ? undefined : addressIn(line);
      const code = current.code ? undefined : codeIn(line);
      if (url || code) this.states.set(id, { ...current, ...(url ? { url } : {}), ...(code ? { code } : {}) });
      if (url && command?.printsOnly && !opened) {
        opened = true;
        this.o.open(url);
      }
    };
    // How it ended: well (then the agent is asked whether it is signed in), or not.
    let ended = false;
    const end = async (ok: boolean, message = `The sign-in did not finish.${terminal}`, kind: SignInFailure = "other") => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      // What it has connected may have changed: asked again next time.
      this.connected.delete(id);
      if (!ok) return void fail(message, kind);
      const after = await adapter.info().catch(() => undefined);
      if (after && after.signedIn === false && !after.apiKey) return void fail(`The sign-in finished, but ${adapter.label} still says it is not signed in.${terminal}`, "still-signed-out");
      this.states.set(id, { state: "done" });
    };
    const env = source.runner.agentEnv(this.o.env);
    const missing = `${adapter.label}'s program was not found, so it could not be started.${terminal}`;
    let child: ChildProcess;
    if (way.kind === "acp") child = this.acp(way.acp(), source.runner, env, see, (ok) => void end(ok), () => void end(false, missing, "not-installed"));
    else {
      const spawned = source.runner.run(command!.bin, command!.args, { env, onLine: see, onErrLine: see });
      child = spawned.child;
      void spawned.exited.then((exit) => (exit.missing ? end(false, missing, "not-installed") : end(exit.code === 0)));
    }
    const timer = setTimeout(() => {
      source.runner.stop(child);
      void end(false, `The sign-in was not finished in time.${terminal}`, "timeout");
    }, this.o.waitMs);
    timer.unref();
    return this.view(id, ways, waiting);
  }

  /**
   * A sign-in through the agent's Agent Client Protocol program: `initialize`, then `authenticate` with its method, over
   * its input and output as lines of JSON-RPC. Its answer to `authenticate` says how it went; the program is stopped
   * then, or when it ends first. It runs in an empty folder of its own, removed after. Anything it asks of the launcher
   * is turned down, and a program that does not offer the method is not asked to use it.
   */
  private acp(acp: Acp, runner: SignInRunner, env: NodeJS.ProcessEnv, see: (line: string) => void, done: (ok: boolean) => void, gone: () => void): ChildProcess {
    const folder = mkdtempSync(join(tmpdir(), "opensourcebook-signin-"));
    let answered = false;
    const finish = (ok: boolean) => {
      if (answered) return;
      answered = true;
      runner.stop(spawned.child);
      done(ok);
    };
    const send = (message: object) => {
      if (spawned.child.stdin?.writable) spawned.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    };
    const onLine = (line: string) => {
      let message: { id?: unknown; method?: unknown; result?: unknown; error?: unknown };
      try {
        message = JSON.parse(line) as typeof message;
      } catch {
        return see(line);
      }
      if (typeof message !== "object" || message === null) return;
      if (typeof message.method === "string") {
        if (message.id !== undefined) send({ id: message.id, error: { code: -32601, message: "Open Sourcebook only signs in here." } });
        return;
      }
      if (message.id === 1) {
        if (message.error !== undefined) return finish(false);
        const offered = (message.result as { authMethods?: unknown } | undefined)?.authMethods;
        if (Array.isArray(offered) && !offered.some((m) => (m as { id?: unknown } | null)?.id === acp.methodId)) return finish(false);
        return send({ id: 2, method: "authenticate", params: { methodId: acp.methodId } });
      }
      if (message.id === 2) finish(message.error === undefined);
    };
    const spawned = runner.run(acp.bin, acp.args, { env, cwd: folder, keepStdin: true, onLine, onErrLine: see });
    void spawned.exited.then((exit) => {
      rmSync(folder, { recursive: true, force: true });
      if (answered) return;
      answered = true;
      if (exit.missing) gone();
      else done(false);
    });
    send({ id: 1, method: "initialize", params: { protocolVersion: ACP_VERSION, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } } });
    return spawned.child;
  }
}
