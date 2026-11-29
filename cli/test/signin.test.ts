import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AgentSignIns, UnknownAgent, addressIn, connectorSource, type SignInAdapter, type SignInRunner, type SignInSource } from "../signin.ts";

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
function runner(seen: { calls: number; env?: NodeJS.ProcessEnv; children: ChildProcess[] } = { calls: 0, children: [] }): SignInRunner & { seen: typeof seen } {
  return {
    seen,
    agentEnv: (env) => ({ PATH: env?.PATH ?? "" }),
    stop: (child) => void child.kill(),
    run(bin, args, options) {
      seen.calls++;
      if (options.env) seen.env = options.env;
      const child = spawn(bin, args, { env: options.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      seen.children.push(child);
      child.stdout?.setEncoding("utf8");
      child.stdout?.on("data", (chunk: string) => chunk.split(/\r?\n/).filter(Boolean).forEach((line) => options.onLine?.(line)));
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

const signIns = (adapter: SignInAdapter, run: SignInRunner, waitMs?: number) => {
  const source: SignInSource = { adapter: (id) => (id === adapter.id ? adapter : undefined), runner: run };
  return new AgentSignIns({ root, env: { PATH: process.env.PATH }, source: async () => source, ...(waitMs ? { waitMs } : {}) });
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
    assert.deepEqual(await s.state("claude"), { agent: "claude", state: "idle" });
    const started = await s.start("claude");
    assert.equal(started.state, "waiting");
    const withUrl = await until(() => s.state("claude"), (v) => v.state === "waiting" && !!v.url);
    assert.equal(withUrl.state === "waiting" && withUrl.url, "https://auth.example/login?state=abc");
    assert.equal((await s.start("claude")).state, "waiting", "a second press while it waits starts nothing");
    assert.equal(run.seen.calls, 1);
    f.finish();
    assert.deepEqual(await until(() => s.state("claude"), (v) => v.state === "done"), { agent: "claude", state: "done" });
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
  assert.deepEqual(said, { agent: "claude", state: "failed", message: "Claude Code isn't installed on this computer yet." });
  assert.equal(none.seen.calls, 0);
  const gone = signIns(agent(undefined, [{ installed: true, signedIn: false }], { signInCommand: () => ({ bin: join(tmpdir(), "no-such-program-opensourcebook"), args: [] }) }), runner());
  await gone.start("claude");
  const failed = await until(() => gone.state("claude"), (v) => v.state === "failed");
  assert.equal(failed.state === "failed" && failed.message, "Claude Code's program was not found, so it could not be started. You can run `claude auth login` in a terminal instead.");
});

test("sign-in: a browser that is never finished is given up on after the wait, and the program is stopped", async () => {
  const f = fake(0);
  try {
    const run = runner();
    const s = signIns(agent(f, [{ installed: true, signedIn: false }]), run, 150);
    await s.start("claude");
    const failed = await until(() => s.state("claude"), (v) => v.state === "failed");
    assert.equal(failed.state === "failed" && failed.message, "The sign-in was not finished in time. You can run `claude auth login` in a terminal instead.");
    const child = run.seen.children[0]!;
    await until(async () => child, (c) => c.exitCode !== null || c.signalCode !== null);
    assert.equal(existsSync(f.go), false, "it was stopped, not finished");
  } finally {
    f.remove();
  }
});

test("sign-in: an agent whose sign-in asks something in a terminal has no button, and an agent that is not one is refused", async () => {
  const s = signIns(agent(undefined, [{ installed: true }]), runner());
  assert.deepEqual(await s.state("claude"), { agent: "claude", state: "unsupported" });
  assert.deepEqual(await s.start("claude"), { agent: "claude", state: "unsupported" });
  await assert.rejects(s.state("nope"), UnknownAgent);
  await assert.rejects(s.start("nope"), UnknownAgent);
});

test("sign-in: the connector's own registry says which agents have a button, and an address is only an https one a browser can open", async () => {
  const source = await connectorSource(root, {});
  assert.deepEqual(source.adapter("claude")!.signInCommand!().args, ["auth", "login"]);
  assert.deepEqual(source.adapter("codex")!.signInCommand!().args, ["login"]);
  assert.equal(source.adapter("opencode")!.signInCommand, undefined);
  assert.equal(source.adapter("nope"), undefined);
  assert.equal(addressIn("Visit https://claude.ai/oauth/authorize?code=true&client_id=x to sign in."), "https://claude.ai/oauth/authorize?code=true&client_id=x");
  assert.equal(addressIn("Go to http://localhost:1455/auth"), undefined);
  assert.equal(addressIn("nothing to see"), undefined);
  assert.equal(addressIn(`https://a.example/${"x".repeat(2100)}`), undefined);
});
