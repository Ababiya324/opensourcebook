/** Running a CLI as a child process: its output line by line, a clean stop, and a plain answer for "is it installed". */
import { delimiter, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { isOwnSetting } from "../names.ts";
import { commandFor } from "./command.ts";

export interface Spawned {
  child: ChildProcess;
  /** Resolves with the exit code (null when killed) and what it wrote to stderr; `missing` when the binary is not there. */
  exited: Promise<{ code: number | null; stderr: string; missing: boolean }>;
}

/**
 * Starts `bin` with `args`. `onLine` gets each line it writes to stdout; `onOutput` gets stdout as it comes, for a
 * question a CLI asks without ending the line; `onErrLine` gets each line it writes to stderr. Its input is ended at
 * once (after `stdin`, when given) unless `keepStdin` is set, for a program that is talked to while it runs.
 */
export function run(bin: string, args: string[], options: { cwd?: string; stdin?: string; keepStdin?: boolean; onLine?: (line: string) => void; onErrLine?: (line: string) => void; onOutput?: (chunk: string) => void; env?: NodeJS.ProcessEnv }): Spawned {
  const env = toolkitEnv(options.env ?? agentEnv());
  // On Windows an agent npm installed is a .cmd file, started here through the script it runs (command.ts).
  const command = commandFor(bin, args, env);
  let child: ChildProcess;
  try {
    child = spawn(command.bin, command.args, { cwd: options.cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, ...(command.verbatim ? { windowsVerbatimArguments: true } : {}) });
  } catch (error) {
    // Some programs cannot be started at all, and Node says so by throwing rather than by an `error` event: on Windows
    // a `.cmd` or `.bat` file it was handed as it is (one not found, so not read as a shim) is `EINVAL`. That is an
    // answer like any other failed start, never a throw out of the caller: a child that never ran, and its end at once,
    // `missing` when the file it names is not there.
    const failed = error as NodeJS.ErrnoException;
    const missing = failed.code === "ENOENT" || !existsSync(command.bin);
    return { child: neverStarted(), exited: Promise.resolve({ code: null, stderr: failed.message ?? String(error), missing }) };
  }
  let stderr = "";
  let buffer = "";
  let missing = false;
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    options.onOutput?.(chunk);
    buffer += chunk;
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) options.onLine?.(line);
      newline = buffer.indexOf("\n");
    }
  });
  child.stderr?.setEncoding("utf8");
  let errBuffer = "";
  child.stderr?.on("data", (chunk: string) => {
    // Kept short: only for telling a failure apart, never forwarded.
    if (stderr.length < 8_000) stderr += chunk;
    if (!options.onErrLine) return;
    errBuffer += chunk;
    let newline = errBuffer.indexOf("\n");
    while (newline >= 0) {
      const line = errBuffer.slice(0, newline).trim();
      errBuffer = errBuffer.slice(newline + 1);
      if (line) options.onErrLine(line);
      newline = errBuffer.indexOf("\n");
    }
    if (errBuffer.length > 64_000) errBuffer = "";
  });
  child.stdin?.on("error", () => undefined);
  if (options.stdin !== undefined) child.stdin?.end(options.stdin);
  else if (!options.keepStdin) child.stdin?.end();
  const exited = new Promise<{ code: number | null; stderr: string; missing: boolean }>((resolve) => {
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") missing = true;
      resolve({ code: null, stderr: stderr || error.message, missing });
    });
    child.on("close", (code) => {
      if (buffer.trim()) options.onLine?.(buffer.trim());
      if (errBuffer.trim()) options.onErrLine?.(errBuffer.trim());
      resolve({ code, stderr, missing });
    });
  });
  return { child, exited };
}

/**
 * A child that never started: no streams, no exit, and nothing to stop. Not Node's own `ChildProcess` made by hand,
 * whose empty handle, asked to stop, signals the connector's own process group.
 */
function neverStarted(): ChildProcess {
  return Object.assign(new EventEmitter(), { stdin: null, stdout: null, stderr: null, pid: undefined, exitCode: null, signalCode: null, killed: false, kill: () => false }) as unknown as ChildProcess;
}

/** Stops a child: asks first, then insists. */
export function stop(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }, 3_000).unref();
}

/** The first line a CLI prints for `args` (its version), or undefined when it is not installed or fails. */
export async function firstLine(bin: string, args: string[], timeoutMs = 10_000): Promise<{ text?: string; missing: boolean }> {
  const lines: string[] = [];
  const spawned = run(bin, args, { onLine: (line) => lines.push(line) });
  const timer = setTimeout(() => stop(spawned.child), timeoutMs);
  const result = await spawned.exited;
  clearTimeout(timer);
  if (result.missing) return { missing: true };
  return result.code === 0 && lines[0] ? { text: lines[0], missing: false } : { missing: false };
}

/** Every line a CLI prints for `args` and its exit code; `missing` when it is not installed. Stopped after `timeoutMs`. */
export async function allLines(bin: string, args: string[], options: { timeoutMs?: number; env?: NodeJS.ProcessEnv; cwd?: string } = {}): Promise<{ lines: string[]; code: number | null; missing: boolean }> {
  const out: string[] = [];
  const spawned = run(bin, args, { onLine: (line) => out.push(line), ...(options.env ? { env: options.env } : {}), ...(options.cwd ? { cwd: options.cwd } : {}) });
  const timer = setTimeout(() => stop(spawned.child), options.timeoutMs ?? 10_000);
  const result = await spawned.exited;
  clearTimeout(timer);
  return { lines: out, code: result.code, missing: result.missing };
}

/** Runtime files are opened read only by the box; outputs remain in the job folder. */
export const toolkitRoot = fileURLToPath(new URL("../../../scenes/", import.meta.url));
export const toolkitReads = ["bin", "package.json", "src/toolkit", "src/features.ts", "src/toolbox/pdf.ts", "engine/core/features.ts", "node_modules"].map(p => resolve(toolkitRoot, p));
export function toolkitEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const bin = resolve(toolkitRoot, "bin");
  // Windows environment keys are case insensitive; do not pass competing Path/PATH entries.
  const entries = Object.entries(env);
  const path = entries.find(([key]) => key.toUpperCase() === "PATH")?.[1] ?? "";
  return { ...Object.fromEntries(entries.filter(([key]) => key.toUpperCase() !== "PATH")), PATH: [bin, ...path.split(delimiter).filter(p => p && p !== bin)].join(delimiter) };
}

/**
 * The connector's environment without Open Sourcebook settings or keys, plus `extra`.
 * The agent finds its own login as it always does.
 */
export function agentEnv(env: NodeJS.ProcessEnv = process.env, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...Object.fromEntries(Object.entries(env).filter(([key]) => !isOwnSetting(key))), ...extra };
}

/** How long a miss (a failed load, or a value turned down) waits before the first ask again; it doubles up to `ms`. */
const FIRST_WAIT_MS = 30_000;

/**
 * A value that is asked for again only once it is older than `ms`. An empty list, a value `good` turns down, or a failed
 * load is not remembered as good: the last good value stays if there is one, otherwise that miss is the answer (the
 * same value, or the same error) until it is asked again, 30 seconds after the first miss and twice as long after each
 * one more, up to `ms`. Asks at the same time share one load.
 */
export class Remembered<T> {
  private value?: { at: number; value: T };
  private miss?: { at: number; wait: number; answer: { value: T } | { error: unknown } };
  private loading?: Promise<T>;
  private readonly ms: number;
  private readonly good: (value: T) => boolean;
  private readonly firstWait: number;

  constructor(ms: number, good: (value: T) => boolean = value => !Array.isArray(value) || value.length > 0, firstWait = FIRST_WAIT_MS) {
    this.ms = ms;
    this.good = good;
    this.firstWait = Math.min(firstWait, ms);
  }

  async get(load: () => Promise<T>): Promise<T> {
    const now = Date.now();
    if (this.value && now - this.value.at < this.ms) return this.value.value;
    if (this.miss && now - this.miss.at < this.miss.wait) {
      if (this.value) return this.value.value;
      if ("error" in this.miss.answer) throw this.miss.answer.error;
      return this.miss.answer.value;
    }
    this.loading ??= this.load(load).finally(() => (this.loading = undefined));
    return this.loading;
  }

  private async load(load: () => Promise<T>): Promise<T> {
    const missed = (answer: { value: T } | { error: unknown }) => {
      this.miss = { at: Date.now(), wait: this.miss ? Math.min(this.miss.wait * 2, this.ms) : this.firstWait, answer };
    };
    let value: T;
    try {
      value = await load();
    } catch (error) {
      missed({ error });
      if (this.value) return this.value.value;
      throw error;
    }
    if (this.good(value)) {
      this.put(value);
      return value;
    }
    missed({ value });
    return this.value ? this.value.value : value;
  }

  /** Remembers `value` as fresh, as when a live check just read it (a sign-out seen by the status check, say). */
  put(value: T): void {
    this.value = { at: Date.now(), value };
    this.miss = undefined;
  }

  /** Forgets the value and any miss, so the next `get` asks again. */
  clear(): void {
    this.value = undefined;
    this.miss = undefined;
  }
}

/** An agent's own words on why its turn failed, as `TurnEnd.said`: one line, at most 300 characters; none when empty. */
export function saidOf(words: string | undefined): { said?: string } {
  const line = words?.replace(/\s+/g, " ").trim();
  return line ? { said: line.length > 300 ? `${line.slice(0, 299)}…` : line } : {};
}

/**
 * A prompt as it is sent to a CLI that runs a prompt starting with `/` as one of its own commands: with a space before
 * the `/`, which it then reads as words.
 */
export function slashSafe(prompt: string): string {
  return prompt.trimStart().startsWith("/") ? ` ${prompt.trimStart()}` : prompt;
}

/** The names a tool call's input gives what it touched, in lower case. */
const TOUCHED = ["file_path", "filepath", "path", "absolutepath", "notebook_path", "target_file", "command", "commandline", "pattern", "glob_pattern", "globpattern", "url", "query"];
/**
 * One short line for a call to one of an agent's own tools, for the log: the tool's name and what it touched (the file,
 * the command, the pattern or the page), from the call's input as its CLI reports it. CLIs name these differently
 * (`file_path`, `path`, `Path`, `CommandLine`), so the names are matched whatever their case.
 */
export function ownToolLine(name: string, input: Record<string, unknown>): string {
  const byName = new Map(Object.entries(input ?? {}).map(([key, value]) => [key.toLowerCase(), value] as const));
  const what = TOUCHED.map((key) => byName.get(key)).find((value) => typeof value === "string" && value) as string | undefined;
  const short = (what ?? "").replace(/\s+/g, " ").trim();
  return short ? `${name} ${short.length > 160 ? `${short.slice(0, 159)}…` : short}` : name;
}
