import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AgentInstalls, connectorInstalls, lineFor, NotConfirmed, shellFor, type InstallAdapter, type InstallSource } from "../agent-install.ts";
import { UnknownAgent } from "../signin.ts";

const root = join(import.meta.dirname, "..", "..");

/** A shell that runs no line: it notes the line it was given and ends with `code` (Node, so it works on every system). */
function fakeShell(code: number, ran: string[]) {
  return (line: string) => {
    ran.push(line);
    return { bin: process.execPath, args: ["-e", `console.log("installing"); process.exit(${code})`] };
  };
}

function agent(found: boolean[], install: InstallAdapter["install"] = { command: "curl -fsSL https://example.test/install.sh | bash", windowsCommand: "irm https://example.test/install.ps1 | iex", url: "https://example.test/docs" }): InstallAdapter {
  let asked = 0;
  return { id: "claude", label: "Claude Code", install, info: async () => ({ installed: found[Math.min(asked++, found.length - 1)]! }) };
}

function installs(adapter: InstallAdapter, platform: NodeJS.Platform, code: number, ran: string[], seen: { env?: NodeJS.ProcessEnv } = {}) {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-agent-install-"));
  const source: InstallSource = {
    adapter: (id) => (id === adapter.id ? adapter : undefined),
    agentEnv: (env) => {
      seen.env = { PATH: env.PATH };
      return seen.env;
    },
  };
  const made = new AgentInstalls({ root, home, platform, env: { PATH: process.env.PATH, PHONE_TOKEN: "secret" }, source: async () => source, shell: fakeShell(code, ran) });
  return { made, home, remove: () => rmSync(home, { recursive: true, force: true }) };
}

const until = async <T>(read: () => Promise<T>, done: (v: T) => boolean, tries = 200): Promise<T> => {
  for (let i = 0; i < tries; i++) {
    const v = await read();
    if (done(v)) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("timed out waiting");
};

test("install: runs only the adapter's own line for this system, and the agent is found after", async () => {
  for (const [platform, line] of [
    ["darwin", "curl -fsSL https://example.test/install.sh | bash"],
    ["linux", "curl -fsSL https://example.test/install.sh | bash"],
    ["win32", "irm https://example.test/install.ps1 | iex"],
  ] as const) {
    const ran: string[] = [];
    const seen: { env?: NodeJS.ProcessEnv } = {};
    const s = installs(agent([false, true]), platform, 0, ran, seen);
    try {
      const before = await s.made.state("claude");
      assert.deepEqual(before, { agent: "claude", label: "Claude Code", url: "https://example.test/docs", command: line, found: false, state: "idle" });
      const started = await s.made.start("claude", line);
      assert.equal(started.state, "installing");
      assert.equal((await s.made.start("claude", line)).state, "installing", "a second press while it runs starts nothing");
      const after = await until(() => s.made.state("claude"), (v) => v.state !== "installing");
      assert.equal(after.state, "done");
      assert.equal(after.found, true, "looked for again once it is done");
      assert.deepEqual(ran, [line]);
      assert.equal(seen.env?.PHONE_TOKEN, undefined, "it runs without the launcher's own tokens");
      assert.match(readFileSync(join(s.home, "logs", "agent-claude-install.log"), "utf8"), /installing/);
    } finally {
      s.remove();
    }
  }
});

test("install: a system with no install line runs nothing and offers only the install page", async () => {
  const ran: string[] = [];
  const s = installs(agent([false], { command: "curl https://example.test/install -fsS | bash", url: "https://example.test/docs" }), "win32", 0, ran);
  try {
    assert.deepEqual(await s.made.state("claude"), { agent: "claude", label: "Claude Code", url: "https://example.test/docs", found: false, state: "unsupported" });
    assert.equal((await s.made.start("claude", "anything")).state, "unsupported");
    assert.deepEqual(ran, []);
  } finally {
    s.remove();
  }
});

test("install: a failed install says plainly what failed and the line to run yourself; Check again looks for the agent again", async () => {
  const ran: string[] = [];
  const s = installs(agent([false, true]), "darwin", 3, ran);
  try {
    await s.made.start("claude", "curl -fsSL https://example.test/install.sh | bash");
    const failed = await until(() => s.made.state("claude"), (v) => v.state !== "installing");
    assert.equal(failed.state, "failed");
    assert.equal(failed.found, false);
    assert.ok(failed.state === "failed" && failed.message.startsWith("Installing Claude Code did not finish."));
    assert.ok(failed.state === "failed" && failed.message.endsWith("You can run this yourself in a terminal: curl -fsSL https://example.test/install.sh | bash"));
    // The person ran it themselves: the next look finds it.
    assert.equal((await s.made.state("claude")).found, true);
    assert.equal(ran.length, 1);
  } finally {
    s.remove();
  }
});

test("install: an agent Open Sourcebook does not know is refused before anything runs", async () => {
  const ran: string[] = [];
  const s = installs(agent([false]), "darwin", 0, ran);
  try {
    await assert.rejects(s.made.start("rm -rf", "rm -rf"), UnknownAgent);
    await assert.rejects(s.made.state("nope"), UnknownAgent);
    assert.deepEqual(ran, []);
  } finally {
    s.remove();
  }
});

test("install lines: the Windows line on Windows, and the shell each runs in", () => {
  const install = { command: "a", windowsCommand: "b", url: "u" };
  assert.equal(lineFor(install, "darwin"), "a");
  assert.equal(lineFor(install, "win32"), "b");
  assert.equal(lineFor({ command: "a", url: "u" }, "win32"), undefined);
  assert.equal(lineFor(undefined, "linux"), undefined);
  assert.deepEqual(shellFor("a", "linux"), { bin: "/bin/sh", args: ["-c", "a"] });
  assert.equal(shellFor("b", "win32").bin, "powershell.exe");
  assert.equal(shellFor("b", "win32").args.at(-1), "b");
});

test("install: every agent in the connector's registry that has an install line gives it through the launcher", async () => {
  const source = await connectorInstalls(root, { PATH: "" });
  const claude = source.adapter("claude");
  assert.ok(claude?.install?.command, "the agent's own file carries its install line");
  assert.equal(source.adapter("nope"), undefined);
  assert.ok(existsSync(join(root, "services", "agent-connector", "src", "agents", "claude.ts")));
});

test("install: nothing runs without the yes to this system's exact line", async () => {
  const ran: string[] = [];
  const s = installs(agent([false]), "darwin", 0, ran);
  try {
    await assert.rejects(s.made.start("claude"), NotConfirmed);
    await assert.rejects(s.made.start("claude", "irm https://example.test/install.ps1 | iex"), NotConfirmed, "a yes to another system's line is not a yes to this one");
    await assert.rejects(s.made.start("claude", "curl https://other.test | sh"), NotConfirmed);
    assert.deepEqual(ran, []);
    assert.equal((await s.made.state("claude")).state, "idle");
  } finally {
    s.remove();
  }
});

test("install: one that takes too long is stopped with everything it started", { skip: process.platform === "win32" && "the group stop is Unix's; Windows uses taskkill /T" }, async () => {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-agent-install-"));
  const pidFile = join(home, "child.pid");
  // The "shell" starts a program of its own that would outlive it, notes that program's pid, and waits.
  const script = `const c = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(c.pid)); setInterval(() => {}, 1000);`;
  const adapter = agent([false]);
  const source: InstallSource = { adapter: (id) => (id === adapter.id ? adapter : undefined), agentEnv: (env) => env };
  const made = new AgentInstalls({ root, home, platform: "darwin", env: { PATH: process.env.PATH }, waitMs: 5000, source: async () => source, shell: () => ({ bin: process.execPath, args: ["-e", script] }) });
  try {
    await made.start("claude", "curl -fsSL https://example.test/install.sh | bash");
    // The program it started is up before the time runs out.
    for (let i = 0; i < 200 && !existsSync(pidFile); i++) await new Promise((r) => setTimeout(r, 25));
    assert.ok(existsSync(pidFile), "the line started its program");
    const failed = await until(() => made.state("claude"), (v) => v.state !== "installing", 600);
    assert.ok(failed.state === "failed" && failed.message.includes("took too long"));
    const pid = Number(readFileSync(pidFile, "utf8"));
    const alive = () => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    for (let i = 0; i < 40 && alive(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(alive(), false, "the program the line started was stopped too");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
