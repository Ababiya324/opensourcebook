import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AgentSignIns, UnknownAgent, UnknownChoice, addressIn, codeIn, connectorSource, type SignInAdapter, type SignInRunner, type SignInSource } from "../signin.ts";

const root = join(import.meta.dirname, "..", "..");
const SECRET = "SECRET-TOKEN-123";

/** A sign-in that prints an address and a secret, waits for a file to exist (the person finishing in the browser), then ends with `code`. */
function fake(code = 0) {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-signin-"));
  const script = join(dir, "login.mjs");
  const go = join(dir, "go");
  writeFileSync(script, `import { existsSync } from "node:fs";\nconsole.log("Open https://auth.example/login?state=abc in your browser");\nconsole.log("${SECRET}");\nconsole.error("${SECRET}");\nconst tick = () => (existsSync(${JSON.stringify(go)}) ? process.exit(${code}) : setTimeout(tick, 20));\ntick();\n`);
  return { dir, script, go, finish: () => writeFileSync(go, "x"), remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Runs the fake program with Node, as the connector's runner would run an agent. */
function runner(seen: { calls: number; env?: NodeJS.ProcessEnv; cwd?: string; children: ChildProcess[] } = { calls: 0, children: [] }): SignInRunner & { seen: typeof seen } {
  const lines = (stream: NodeJS.ReadableStream | null, to?: (line: string) => void) => {
    stream?.setEncoding("utf8");
    let buffer = "";
    stream?.on("data", (chunk: string) => {
      buffer += chunk;
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? "";
      parts.filter(Boolean).forEach((line) => to?.(line));
    });
  };
  return {
    seen,
    agentEnv: (env) => ({ PATH: env?.PATH ?? "" }),
    stop: (child) => void child.kill(),
    run(bin, args, options) {
      seen.calls++;
      if (options.env) seen.env = options.env;
      if (options.cwd) seen.cwd = options.cwd;
      const child = spawn(bin, args, { env: options.env, cwd: options.cwd, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      seen.children.push(child);
      child.stdin?.on("error", () => undefined);
      if (!options.keepStdin) child.stdin?.end();
      lines(child.stdout, options.onLine);
      lines(child.stderr, options.onErrLine);
      const exited = new Promise<{ code: number | null; stderr: string; missing: boolean }>((resolve) => {
        child.on("error", (error: NodeJS.ErrnoException) => resolve({ code: null, stderr: "", missing: error.code === "ENOENT" }));
        child.on("close", (code) => resolve({ code, stderr: "", missing: false }));
      });
      return { child, exited };
    },
  };
}

function agent(f: ReturnType<typeof fake> | undefined, info: Array<{ installed: boolean; signedIn?: boolean; apiKey?: boolean }>, over: Partial<SignInAdapter> = {}): SignInAdapter {
  let asked = 0;
  return {
    id: "claude",
    label: "Claude Code",
    signIn: "claude auth login",
    ...(f ? { signInCommand: () => ({ bin: process.execPath, args: [f.script] }) } : {}),
    info: async () => info[Math.min(asked++, info.length - 1)]!,
    ...over,
  };
}

/** The sign-ins for one agent, with the pages the launcher opened kept in `opened` instead of opening a browser. */
const signIns = (adapter: SignInAdapter, run: SignInRunner, waitMs?: number, opened: string[] = []) => {
  const source: SignInSource = { adapter: (id) => (id === adapter.id ? adapter : undefined), runner: run };
  return new AgentSignIns({ root, env: { PATH: process.env.PATH }, platform: "darwin", source: async () => source, open: (url) => void opened.push(url), ...(waitMs ? { waitMs } : {}) });
};

const until = async <T>(read: () => Promise<T>, done: (v: T) => boolean): Promise<T> => {
  for (let i = 0; i < 200; i++) {
    const v = await read();
    if (done(v)) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("timed out waiting");
};

test("sign-in: waits while the browser is open, keeps the address it printed, and is done once the agent says it is signed in", async () => {
  const f = fake(0);
  try {
    const run = runner();
    const s = signIns(agent(f, [{ installed: true, signedIn: false }, { installed: true, signedIn: true }]), run);
    assert.deepEqual(await s.state("claude"), { agent: "claude", system: "darwin", lineOpensBrowser: true, state: "idle" });
    const started = await s.start("claude");
    assert.equal(started.state, "waiting");
    const withUrl = await until(() => s.state("claude"), (v) => v.state === "waiting" && !!v.url);
    assert.equal(withUrl.state === "waiting" && withUrl.url, "https://auth.example/login?state=abc");
    assert.equal((await s.start("claude")).state, "waiting", "a second press while it waits starts nothing");
    assert.equal(run.seen.calls, 1);
    f.finish();
    assert.deepEqual(await until(() => s.state("claude"), (v) => v.state === "done"), { agent: "claude", system: "darwin", lineOpensBrowser: true, state: "done" });
  } finally {
    f.remove();
  }
});

test("sign-in: the program runs with the connector's environment for an agent, and nothing it says is kept", async () => {
  const f = fake(1);
  try {
    const run = runner();
    const s = signIns(agent(f, [{ installed: true, signedIn: false }]), run);
    await s.start("claude");
    f.finish();
    const failed = await until(() => s.state("claude"), (v) => v.state === "failed");
    assert.deepEqual(Object.keys(run.seen.env ?? {}), ["PATH"], "run with the environment the runner made, not the launcher's own");
    assert.equal(failed.state === "failed" && failed.message, "The sign-in did not finish. You can run `claude auth login` in a terminal instead.");
    assert.equal(failed.state === "failed" && failed.kind, "other");
    assert.ok(!JSON.stringify(failed).includes(SECRET), "what the program printed is not kept");
    const waitingJson = JSON.stringify(await s.state("claude"));
    assert.ok(!waitingJson.includes(SECRET));
  } finally {
    f.remove();
  }
});

test("sign-in: a program that ends well but leaves the agent signed out says so, and one on an API key counts as signed in", async () => {
  const f = fake(0);
  const g = fake(0);
  try {
    const out = signIns(agent(f, [{ installed: true, signedIn: false }, { installed: true, signedIn: false }]), runner());
    await out.start("claude");
    f.finish();
    const failed = await until(() => out.state("claude"), (v) => v.state === "failed");
    assert.equal(failed.state === "failed" && failed.message, "The sign-in finished, but Claude Code still says it is not signed in. You can run `claude auth login` in a terminal instead.");
    assert.equal(failed.state === "failed" && failed.kind, "still-signed-out");
    const key = signIns(agent(g, [{ installed: true, signedIn: false }, { installed: true, signedIn: false, apiKey: true }]), runner());
    await key.start("claude");
    g.finish();
    assert.equal((await until(() => key.state("claude"), (v) => v.state === "done")).state, "done");
  } finally {
    f.remove();
    g.remove();
  }
});

test("sign-in: an agent that is not installed is told so and nothing is started; a program that is not there says so", async () => {
  const none = runner();
  const missing = signIns(agent(undefined, [{ installed: false }], { signInCommand: () => ({ bin: "x", args: [] }) }), none);
  const said = await missing.start("claude");
  assert.deepEqual(said, { agent: "claude", system: "darwin", lineOpensBrowser: true, state: "failed", message: "Claude Code isn't installed on this computer yet.", kind: "not-installed" });
  assert.equal(none.seen.calls, 0);
  const gone = signIns(agent(undefined, [{ installed: true, signedIn: false }], { signInCommand: () => ({ bin: join(tmpdir(), "no-such-program-opensourcebook"), args: [] }) }), runner());
  await gone.start("claude");
  const failed = await until(() => gone.state("claude"), (v) => v.state === "failed");
  assert.equal(failed.state === "failed" && failed.message, "Claude Code's program was not found, so it could not be started. You can run `claude auth login` in a terminal instead.");
  assert.equal(failed.state === "failed" && failed.kind, "not-installed");
});

test("sign-in: a browser that is never finished is given up on after the wait, and the program is stopped", async () => {
  const f = fake(0);
  try {
    const run = runner();
    const s = signIns(agent(f, [{ installed: true, signedIn: false }]), run, 150);
    await s.start("claude");
    const failed = await until(() => s.state("claude"), (v) => v.state === "failed");
    assert.equal(failed.state === "failed" && failed.message, "The sign-in was not finished in time. You can run `claude auth login` in a terminal instead.");
    assert.equal(failed.state === "failed" && failed.kind, "timeout");
    const child = run.seen.children[0]!;
    await until(async () => child, (c) => c.exitCode !== null || c.signalCode !== null);
    assert.equal(existsSync(f.go), false, "it was stopped, not finished");
  } finally {
    f.remove();
  }
});

test("sign-in: an agent whose sign-in asks something in a terminal has no button, and an agent that is not one is refused", async () => {
  const s = signIns(agent(undefined, [{ installed: true }]), runner());
  assert.deepEqual(await s.state("claude"), { agent: "claude", system: "darwin", state: "unsupported" });
  assert.deepEqual(await s.start("claude"), { agent: "claude", system: "darwin", state: "unsupported" });
  await assert.rejects(s.state("nope"), UnknownAgent);
  await assert.rejects(s.start("nope"), UnknownAgent);
});

test("sign-in: the connector's own registry says which agents have a button, and an address is only an https one a browser can open", async () => {
  const source = await connectorSource(root, {});
  assert.deepEqual(source.adapter("claude")!.signInCommand!().args, ["auth", "login"]);
  assert.deepEqual(source.adapter("codex")!.signInCommand!().args, ["login"]);
  assert.equal(source.adapter("opencode")!.signInCommand, undefined);
  assert.deepEqual(source.adapter("opencode")!.signInChoices!.map((c) => c.id), ["opencode", "chatgpt", "github-copilot"]);
  assert.equal(source.adapter("gemini")!.signInAcp!().methodId, "oauth-personal");
  assert.equal(source.adapter("vibe")!.signInAcp!().methodId, "browser-auth");
  for (const none of ["antigravity", "qwen"]) {
    const a = source.adapter(none)!;
    assert.equal(a.signInCommand ?? a.signInChoices ?? a.signInAcp, undefined, `${none} keeps the terminal line`);
  }
  assert.equal(source.adapter("nope"), undefined);
  assert.equal(addressIn("Visit https://claude.ai/oauth/authorize?code=true&client_id=x to sign in."), "https://claude.ai/oauth/authorize?code=true&client_id=x");
  assert.equal(addressIn("Go to http://localhost:1455/auth"), undefined);
  assert.equal(addressIn("nothing to see"), undefined);
  assert.equal(addressIn(`https://a.example/${"x".repeat(2100)}`), undefined);
});

test("sign-in: a code the program says to enter is kept, and an address in colour or after a frame is still found", () => {
  assert.equal(codeIn("│  Enter code: WDJB-MJHT"), "WDJB-MJHT");
  assert.equal(codeIn("Open https://x.example on any device and enter code: ab12cd."), "ab12cd");
  assert.equal(codeIn("\x1b[36mEnter code: 1A2B-3C4D\x1b[39m"), "1A2B-3C4D");
  assert.equal(codeIn("Complete authorization in your browser."), undefined);
  assert.equal(codeIn(SECRET), undefined);
  assert.equal(addressIn("│  \x1b[2mhttps://github.com/login/device\x1b[22m"), "https://github.com/login/device");
});

/** A sign-in that only prints its page and a code (no browser of its own), then waits for the person, as OpenCode's does with no terminal. */
function device(code = 0) {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-signin-"));
  const script = join(dir, "device.mjs");
  const go = join(dir, "go");
  writeFileSync(script, `import { existsSync } from "node:fs";\nconsole.log("│  Enter code: WDJB-MJHT");\nconsole.log("│  https://github.com/login/device");\nconsole.log("https://github.com/other");\nconsole.log("◇  Waiting for authorization...");\nconst tick = () => (existsSync(${JSON.stringify(go)}) ? process.exit(${code}) : setTimeout(tick, 20));\ntick();\n`);
  return { dir, script, go, finish: () => writeFileSync(go, "x"), remove: () => rmSync(dir, { recursive: true, force: true }) };
}

test("sign-in: an agent with several ways says them, starts only the one picked, shows the code to enter and opens the page once itself", async () => {
  const f = device(0);
  try {
    const run = runner();
    const opened: string[] = [];
    const picked: string[] = [];
    const way = (id: string, label: string) => ({ id, label, command: () => (picked.push(id), { bin: process.execPath, args: [f.script], printsOnly: true }) });
    const adapter = agent(undefined, [{ installed: true }], { id: "opencode", label: "OpenCode", signIn: "opencode auth login", signInChoices: [way("chatgpt", "ChatGPT"), way("github-copilot", "GitHub Copilot")] });
    const s = signIns(adapter, run, undefined, opened);
    const choices = [{ id: "chatgpt", label: "ChatGPT" }, { id: "github-copilot", label: "GitHub Copilot" }];
    assert.deepEqual(await s.state("opencode"), { agent: "opencode", system: "darwin", choices, state: "idle" });
    await assert.rejects(s.start("opencode"), UnknownChoice, "no way picked");
    await assert.rejects(s.start("opencode", "nope"), UnknownChoice, "a way it does not offer");
    assert.equal(run.seen.calls, 0);
    const started = await s.start("opencode", "github-copilot");
    assert.equal(started.state === "waiting" && started.choice, "github-copilot");
    const ready = await until(() => s.state("opencode"), (v) => v.state === "waiting" && !!v.url && !!v.code);
    assert.deepEqual(ready.state === "waiting" && [ready.url, ready.code, ready.choice], ["https://github.com/login/device", "WDJB-MJHT", "github-copilot"]);
    assert.deepEqual(picked, ["github-copilot"]);
    assert.deepEqual(opened, ["https://github.com/login/device"], "the first address, opened once");
    f.finish();
    assert.equal((await until(() => s.state("opencode"), (v) => v.state === "done")).state, "done");
    assert.deepEqual(opened, ["https://github.com/login/device"]);
  } finally {
    f.remove();
  }
});

test("sign-in: a program that opens the browser itself is not doubled by the launcher", async () => {
  const f = fake(0);
  try {
    const opened: string[] = [];
    const s = signIns(agent(f, [{ installed: true }]), runner(), undefined, opened);
    await s.start("claude");
    await until(() => s.state("claude"), (v) => v.state === "waiting" && !!v.url);
    f.finish();
    await until(() => s.state("claude"), (v) => v.state === "done");
    assert.deepEqual(opened, []);
  } finally {
    f.remove();
  }
});

/**
 * An agent's Agent Client Protocol program: answers `initialize` with its sign-in methods and `authenticate` once a
 * file exists (the person finishing in the browser), printing its page on stderr. It first asks the launcher something
 * and writes down what it was told. `mode`: `ok`, `error` (the sign-in failed), `silent` (never answers) or `other` (offers no such method).
 */
function acpFake(mode: "ok" | "error" | "silent" | "other") {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-signin-"));
  const script = join(dir, "acp.mjs");
  const go = join(dir, "go");
  const told = join(dir, "told");
  const asked = join(dir, "asked");
  writeFileSync(
    script,
    `import { createInterface } from "node:readline";
import { appendFileSync, existsSync } from "node:fs";
const mode = ${JSON.stringify(mode)};
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
console.error("${SECRET}");
send({ id: "ask-1", method: "fs/read_text_file", params: { path: "/etc/hosts" } });
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  appendFileSync(${JSON.stringify(asked)}, (m.method ?? "reply") + "\\n");
  if (m.id === "ask-1") return appendFileSync(${JSON.stringify(told)}, JSON.stringify(m));
  if (mode === "silent") return;
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1, authMethods: [{ id: mode === "other" ? "something-else" : "browser-auth", name: "Sign in" }] } });
  if (m.method === "authenticate") {
    if (m.params.methodId !== "browser-auth") return send({ id: m.id, error: { code: -32602, message: "no" } });
    console.error("Otherwise navigate to: https://auth.example/acp?state=1");
    const tick = () => (existsSync(${JSON.stringify(go)}) ? send(mode === "ok" ? { id: m.id, result: {} } : { id: m.id, error: { code: -32000, message: "${SECRET}" } }) : setTimeout(tick, 20));
    tick();
  }
});
`,
  );
  return { dir, script, go, told, asked, finish: () => writeFileSync(go, "x"), remove: () => rmSync(dir, { recursive: true, force: true }) };
}

const acpAgent = (f: ReturnType<typeof acpFake>, info: Array<{ installed: boolean; signedIn?: boolean }> = [{ installed: true }]) =>
  agent(undefined, info, { id: "vibe", label: "Mistral Vibe", signIn: "vibe --setup", signInAcp: () => ({ bin: process.execPath, args: [f.script], methodId: "browser-auth" }) });

test("sign-in over the agent's protocol: it is asked to sign in, its page is kept, it is stopped after its answer, and nothing it asks is done", async () => {
  const f = acpFake("ok");
  try {
    const run = runner();
    const opened: string[] = [];
    const s = signIns(acpAgent(f), run, undefined, opened);
    assert.deepEqual(await s.state("vibe"), { agent: "vibe", system: "darwin", state: "idle" });
    assert.equal((await s.start("vibe")).state, "waiting");
    const withUrl = await until(() => s.state("vibe"), (v) => v.state === "waiting" && !!v.url);
    assert.equal(withUrl.state === "waiting" && withUrl.url, "https://auth.example/acp?state=1");
    assert.deepEqual(opened, [], "it opens the browser itself");
    f.finish();
    assert.deepEqual(await until(() => s.state("vibe"), (v) => v.state === "done"), { agent: "vibe", system: "darwin", state: "done" });
    const child = run.seen.children[0]!;
    await until(async () => child, (c) => c.exitCode !== null || c.signalCode !== null);
    assert.equal(child.signalCode, "SIGTERM", "stopped after it answered");
    assert.deepEqual(readFileSync(f.asked, "utf8").trim().split("\n").sort(), ["authenticate", "initialize", "reply"]);
    assert.equal(JSON.parse(readFileSync(f.told, "utf8")).error.code, -32601, "what it asked of the launcher was turned down");
    assert.ok(run.seen.cwd && !existsSync(run.seen.cwd), "it ran in a folder of its own, removed after");
    assert.ok(!JSON.stringify(await s.state("vibe")).includes(SECRET));
  } finally {
    f.remove();
  }
});

test("sign-in over the agent's protocol: an error answer, a method it does not offer, and a signed-out agent after all fail with the terminal line", async () => {
  const bad = acpFake("error");
  const other = acpFake("other");
  const out = acpFake("ok");
  try {
    const terminal = "The sign-in did not finish. You can run `vibe --setup` in a terminal instead.";
    const s = signIns(acpAgent(bad), runner());
    await s.start("vibe");
    bad.finish();
    const failed = await until(() => s.state("vibe"), (v) => v.state === "failed");
    assert.equal(failed.state === "failed" && failed.message, terminal);
    assert.ok(!JSON.stringify(failed).includes(SECRET), "its error is not passed on");
    const o = signIns(acpAgent(other), runner());
    await o.start("vibe");
    const refused = await until(() => o.state("vibe"), (v) => v.state === "failed");
    assert.equal(refused.state === "failed" && refused.message, terminal);
    assert.ok(!readFileSync(other.asked, "utf8").includes("authenticate"), "a method it does not offer is not asked for");
    const signedOut = signIns(acpAgent(out, [{ installed: true }, { installed: true, signedIn: false }]), runner());
    await signedOut.start("vibe");
    out.finish();
    const still = await until(() => signedOut.state("vibe"), (v) => v.state === "failed");
    assert.equal(still.state === "failed" && still.message, "The sign-in finished, but Mistral Vibe still says it is not signed in. You can run `vibe --setup` in a terminal instead.");
    assert.equal(still.state === "failed" && still.kind, "still-signed-out");
  } finally {
    bad.remove();
    other.remove();
    out.remove();
  }
});

test("sign-in over the agent's protocol: a program that never answers is given up on after the wait, stopped, and its folder removed", async () => {
  const f = acpFake("silent");
  try {
    const run = runner();
    const s = signIns(acpAgent(f), run, 200);
    await s.start("vibe");
    const failed = await until(() => s.state("vibe"), (v) => v.state === "failed");
    assert.equal(failed.state === "failed" && failed.message, "The sign-in was not finished in time. You can run `vibe --setup` in a terminal instead.");
    assert.equal(failed.state === "failed" && failed.kind, "timeout");
    const child = run.seen.children[0]!;
    await until(async () => child, (c) => c.exitCode !== null || c.signalCode !== null);
    await until(async () => existsSync(run.seen.cwd!), (there) => !there);
    const missing = signIns(agent(undefined, [{ installed: true }], { signInAcp: () => ({ bin: join(tmpdir(), "no-such-program-opensourcebook"), args: [], methodId: "x" }) }), runner());
    await missing.start("claude");
    const gone = await until(() => missing.state("claude"), (v) => v.state === "failed");
    assert.equal(gone.state === "failed" && gone.message, "Claude Code's program was not found, so it could not be started. You can run `claude auth login` in a terminal instead.");
  } finally {
    f.remove();
  }
});

test("sign-in: every answer says the launcher's own system, so a page seen elsewhere still says this computer's steps", async () => {
  const adapter = agent(undefined, [{ installed: true }]);
  const source: SignInSource = { adapter: (id) => (id === adapter.id ? adapter : undefined), runner: runner() };
  for (const platform of ["win32", "linux", "darwin"] as const) {
    const s = new AgentSignIns({ root, env: {}, platform, source: async () => source });
    assert.equal((await s.state("claude")).system, platform);
  }
  const here = new AgentSignIns({ root, env: {}, source: async () => source });
  assert.equal((await here.state("claude")).system, process.platform);
});

test("sign-in: says the line opens the browser only where its one way here is that same program", async () => {
  const state = (over: Partial<SignInAdapter>) => signIns(agent(undefined, [{ installed: true }], over), runner()).state("claude");
  assert.equal((await state({ signInCommand: () => ({ bin: "x", args: [] }) })).lineOpensBrowser, true);
  const way = { id: "a", label: "A", command: () => ({ bin: "x", args: [] }) };
  assert.equal((await state({ signInChoices: [way, { ...way, id: "b" }] })).lineOpensBrowser, undefined, "several ways: its line asks which");
  assert.equal((await state({ signInAcp: () => ({ bin: "x", args: [], methodId: "m" }) })).lineOpensBrowser, undefined, "its own protocol: the line may ask in the terminal");
  assert.equal((await state({})).lineOpensBrowser, undefined);
});

test("sign-in: each way carries the accounts the agent has connected for it, by name only; unknown stays absent", async () => {
  const way = (id: string, label: string) => ({ id, label, command: () => ({ bin: process.execPath, args: ["-e", ""] }) });
  const ways = { id: "opencode", label: "OpenCode", signInChoices: [way("opencode", "OpenCode account"), way("chatgpt", "ChatGPT"), way("github-copilot", "GitHub Copilot")] };
  const answers = [
    [
      { way: "opencode", accounts: [{ label: "Personal", secret: SECRET }, { active: true }] },
      { way: "chatgpt", accounts: [] },
    ],
    undefined,
  ];
  for (const answer of answers) {
    const adapter = agent(undefined, [{ installed: true }], { ...ways, connectedAccounts: async () => answer as never });
    const state = await signIns(adapter, runner()).state("opencode");
    if (answer) {
      assert.deepEqual(state.choices, [
        { id: "opencode", label: "OpenCode account", connected: [{ label: "Personal" }, { active: true }] },
        { id: "chatgpt", label: "ChatGPT", connected: [] },
        { id: "github-copilot", label: "GitHub Copilot" },
      ]);
      assert.ok(!JSON.stringify(state).includes(SECRET), "nothing but the label and whether it is in use");
    } else assert.deepEqual(state.choices, [{ id: "opencode", label: "OpenCode account" }, { id: "chatgpt", label: "ChatGPT" }, { id: "github-copilot", label: "GitHub Copilot" }]);
  }
  const throws = agent(undefined, [{ installed: true }], { ...ways, connectedAccounts: () => Promise.reject(new Error("boom")) });
  assert.ok((await signIns(throws, runner()).state("opencode")).choices!.every((c) => !("connected" in c)), "a failed answer is unknown");
});

test("sign-in: the connected accounts are kept a few seconds, and asked again once a sign-in ends", async () => {
  const f = device(0);
  try {
    let asked = 0;
    let now: { way: string; accounts: { label?: string }[] }[] = [{ way: "chatgpt", accounts: [] }];
    const way = (id: string, label: string) => ({ id, label, command: () => ({ bin: process.execPath, args: [f.script], printsOnly: true }) });
    const adapter = agent(undefined, [{ installed: true }], {
      id: "opencode",
      label: "OpenCode",
      signInChoices: [way("chatgpt", "ChatGPT"), way("github-copilot", "GitHub Copilot")],
      connectedAccounts: async () => (asked++, now),
    });
    const s = signIns(adapter, runner());
    await s.state("opencode");
    await s.state("opencode");
    assert.equal(asked, 1, "kept between quick asks");
    await s.start("opencode", "chatgpt");
    await until(() => s.state("opencode"), (v) => v.state === "waiting" && !!v.url);
    assert.equal(asked, 1, "not asked while the browser is waited for");
    now = [{ way: "chatgpt", accounts: [{ label: "Personal" }] }];
    f.finish();
    const done = await until(() => s.state("opencode"), (v) => v.state === "done");
    assert.deepEqual(done.choices?.find((c) => c.id === "chatgpt")?.connected, [{ label: "Personal" }]);
    assert.equal(asked, 2);
  } finally {
    f.remove();
  }
});
