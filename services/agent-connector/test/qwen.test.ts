/**
 * Qwen Code: its command line, the MCP config and environment a turn gets, what it says about itself, how a turn runs
 * and ends, and reading its stream-json events. The events are in the shape Qwen Code 0.29.4 wrote them in real turns.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SANDBOX_EXEC } from "../src/box.ts";
import { classifyQwen, QWEN_LOCK_BROKE, QWEN_LOCK_PROFILE, QWEN_NO_LOCK, QWEN_NOTE, QWEN_OWN, QWEN_OWN_TOOLS, QWEN_WORK_TOOLS, qwenAdapter, qwenArgs, qwenEffortSettings, qwenEnv, qwenLockEnv, qwenLockFile, qwenLockHere, qwenLockProfile, qwenMcpConfig, qwenSignIn, qwenSystemSettingsInPlace, readQwenLine } from "../src/agents/qwen.ts";
import { installForPlatform } from "../src/agents/types.ts";
import { fakeCli } from "./fake-cli.ts";

const base = { turnId: "t1", systemPrompt: "You are Open Sourcebook's chat.", prompt: "hi", cwd: "/tmp/opensourcebook-agent-x", mcp: { name: "opensourcebook", url: "http://127.0.0.1:8650/mcp/t1", headers: { Authorization: "Bearer s3cret" } } };

const TURN = [
  { type: "system", subtype: "init", session_id: "s1", cwd: "/tmp/x", tools: [], mcp_servers: [{ name: "opensourcebook", status: "connected" }], model: "deepseek-v4-pro", permission_mode: "default" },
  { type: "assistant", session_id: "s1", parent_tool_use_id: null, message: { role: "assistant", model: "deepseek-v4-pro", content: [{ type: "thinking", thinking: "Reply with pong." }], usage: { input_tokens: 0, output_tokens: 0 } } },
  { type: "assistant", session_id: "s1", parent_tool_use_id: null, message: { role: "assistant", model: "deepseek-v4-pro", content: [{ type: "text", text: "Let me answer." }, { type: "tool_use", id: "c1", name: "mcp__opensourcebook__reply", input: { text: "pong" } }] } },
  { type: "user", session_id: "s1", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: "ok" }] } },
  { type: "assistant", session_id: "s1", parent_tool_use_id: "c9", message: { role: "assistant", content: [{ type: "text", text: "A sub-agent's words." }] } },
  { type: "assistant", session_id: "s1", parent_tool_use_id: null, message: { role: "assistant", model: "deepseek-v4-pro", content: [{ type: "text", text: "Done." }] } },
  { type: "result", subtype: "success", session_id: "s1", is_error: false, duration_ms: 5634, num_turns: 2, result: "Done.", usage: { input_tokens: 1758, output_tokens: 264, cache_read_input_tokens: 896, total_tokens: 2022 }, permission_denials: [] },
].map((event) => JSON.stringify(event));

const NO_AUTH = JSON.stringify({ type: "result", subtype: "error_during_execution", session_id: "s2", is_error: true, duration_ms: 0, num_turns: 0, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [], error: { message: "No auth type is selected. Please configure an auth type (e.g. via settings or `--auth-type`) before running in non-interactive mode." } });

test("its command line: stream-json, safe mode, every tool of its own left out, only Open Sourcebook's server, no session saved", () => {
  const args = qwenArgs({ ...base, model: "qwen3-coder-plus" }, "/tmp/q/mcp.json");
  assert.deepEqual(args.slice(0, 2), ["--output-format", "stream-json"]);
  assert.ok(args.includes("--safe-mode"));
  assert.equal(args[args.indexOf("--approval-mode") + 1], "default");
  assert.equal(args[args.indexOf("--chat-recording") + 1], "false");
  assert.equal(args[args.indexOf("--mcp-config") + 1], "/tmp/q/mcp.json");
  assert.equal(args[args.indexOf("--allowed-mcp-server-names") + 1], "opensourcebook");
  const excluded = args[args.indexOf("--exclude-tools") + 1]!.split(",");
  assert.deepEqual(excluded, QWEN_OWN_TOOLS);
  for (const tool of ["run_shell_command", "read_file", "write_file", "edit", "web_fetch", "web_search", "agent", "skill", "tool_search", "tool_call"]) assert.ok(excluded.includes(tool), tool);
  assert.equal(args[args.indexOf("--model") + 1], "qwen3-coder-plus");
  assert.ok(!args.includes("--yolo") && !args.includes("--bare"), "never every tool approved; bare would drop its sign-in");
  assert.ok(!qwenArgs(base, "/m").includes("--model"), "its own default model");
});

test("its MCP config: Open Sourcebook's server over HTTP, trusted, with the turn's headers", () => {
  assert.deepEqual(qwenMcpConfig(base), { mcpServers: { opensourcebook: { httpUrl: base.mcp.url, headers: base.mcp.headers, trust: true, timeout: 900_000 } } });
});

test("its environment: Open Sourcebook's system prompt, never Open Sourcebook's own settings", () => {
  const env = qwenEnv("/tmp/q/system.md", { PATH: "/usr/bin", OPENSOURCEBOOK_CONNECTOR_TOKEN: "x", QWEN_CODE_TRUSTED_FOLDERS_PATH: "/x", OPENAI_API_KEY: "theirs" });
  assert.equal(env.QWEN_SYSTEM_MD, "/tmp/q/system.md");
  assert.equal(env.OPENSOURCEBOOK_CONNECTOR_TOKEN, undefined);
  assert.equal(env.QWEN_CODE_TRUSTED_FOLDERS_PATH, undefined);
  assert.equal(env.OPENAI_API_KEY, "theirs", "how it signs in is its own business, as in any shell of theirs");
});

test("what it says about itself: not installed, or its version and how it answers; its own models, install and sign-in", async () => {
  const adapter = qwenAdapter({ bin: "/nonexistent/qwen" });
  assert.deepEqual(await adapter.info(), { installed: false });
  assert.equal(adapter.signIn, "/nonexistent/qwen");
  assert.equal(adapter.signInCommand, undefined, "its sign-in asks in a terminal");
  assert.equal(adapter.models, undefined, "its models are its provider's");
  assert.deepEqual(adapter.efforts!.map((e) => e.id), ["low", "medium", "high", "xhigh", "max"]);
  assert.match(installForPlatform(adapter.install!, "darwin").command!, /install-qwen-standalone\.sh \| bash$/);
  assert.match(installForPlatform(adapter.install!, "win32").command!, /^irm .*install-qwen-standalone\.ps1 \| iex$/);
  assert.equal(adapter.signInNeeded, true, "it answers only once its provider is set up");
  const cli = fakeCli([{ args: "--version", out: "0.29.4\n" }]);
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-qwen-home-"));
  try {
    assert.deepEqual(await qwenAdapter({ bin: cli.bin, home, env: {} }).info(), { installed: true, version: "0.29.4", signedIn: false, note: QWEN_NOTE }, "no provider set up: signed out");
    assert.deepEqual(cli.calls(), ["--version"]);
  } finally {
    cli.remove();
    rmSync(home, { recursive: true, force: true });
  }
});

test("a turn: the prompt on stdin, its files removed, the main agent's last words, tokens and model", async () => {
  const cli = fakeCli([{ args: "--output-format stream-json", out: `${TURN.join("\n")}\n` }]);
  try {
    const end = await qwenAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir(), prompt: "/stats" }).done;
    assert.deepEqual(end, { ok: true, text: "Done.", model: "deepseek-v4-pro", tokensIn: 1758, inputTokens: 862, tokensOut: 264, cacheReadTokens: 896 });
    assert.deepEqual(cli.stdins(), [" /stats"], "a leading / is sent as words, not one of its commands");
    const args = cli.calls()[0]!.split(" ");
    const mcp = args[args.indexOf("--mcp-config") + 1]!;
    assert.match(mcp, /opensourcebook-qwen-.*mcp\.json$/);
    assert.ok(!existsSync(mcp), "removed when the turn ends");
    assert.ok(cli.env().some((line) => /^QWEN_SYSTEM_MD=.*opensourcebook-qwen-.*system\.md$/.test(line)));
  } finally {
    cli.remove();
  }
});

test("a turn's end: no sign-in, missing, out of its limit, or another error in its own words", async () => {
  const signedOut = fakeCli([{ args: "--output-format", out: `${NO_AUTH}\n`, code: 1 }]);
  try {
    const end = await qwenAdapter({ bin: signedOut.bin }).run({ ...base, cwd: tmpdir() }).done;
    assert.equal(end.ok, false);
    assert.equal(end.problem, "agentSignedOut");
    assert.match(end.said!, /^No auth type is selected/);
    assert.equal((await qwenAdapter({ bin: "/nonexistent/qwen" }).run({ ...base, cwd: tmpdir() }).done).problem, "agentMissing");
  } finally {
    signedOut.remove();
  }
  assert.equal(classifyQwen("[API Error: 429 Too Many Requests]"), "agentLimit");
  assert.equal(classifyQwen("401 Incorrect API key provided"), "agentSignedOut");
  assert.equal(classifyQwen("boom"), "error");
});

test("its events: only the main agent's words since its last tool call, the model, and the result's tokens", () => {
  const seen: Parameters<typeof readQwenLine>[1] = {};
  for (const line of ["Warning: Node.js 24 can cause high memory use", ...TURN]) readQwenLine(line, seen);
  assert.deepEqual(seen, { model: "deepseek-v4-pro", text: "Done.", status: "success", result: "Done.", tokensIn: 1758, inputTokens: 862, cacheReadTokens: 896, tokensOut: 264 });
  const mid: Parameters<typeof readQwenLine>[1] = {};
  for (const line of TURN.slice(0, 3)) readQwenLine(line, mid);
  assert.equal(mid.text, undefined, "words said beside a tool call are not its last words");
});

test("an effort: its setting alone, in a settings file of the turn's own named as its system settings, removed after", async () => {
  assert.deepEqual(qwenEffortSettings("high"), { model: { reasoningEffort: "high" } });
  assert.equal(qwenEnv("/s", { PATH: "/usr/bin" }, "/tmp/q/settings.json").QWEN_CODE_SYSTEM_SETTINGS_PATH, "/tmp/q/settings.json");
  assert.equal(qwenEnv("/s", { PATH: "/usr/bin" }).QWEN_CODE_SYSTEM_SETTINGS_PATH, undefined, "no effort, nothing added");
  assert.equal(qwenEnv("/s", { QWEN_CODE_SYSTEM_SETTINGS_PATH: "/admin.json" }).QWEN_CODE_SYSTEM_SETTINGS_PATH, "/admin.json", "an admin's own kept");
  // Qwen's system settings already in place are never put aside.
  assert.equal(qwenSystemSettingsInPlace({ QWEN_CODE_SYSTEM_SETTINGS_PATH: "/admin.json" }, "linux", () => false), true);
  assert.equal(qwenSystemSettingsInPlace({}, "darwin", (path) => path === "/Library/Application Support/QwenCode/settings.json"), true);
  assert.equal(qwenSystemSettingsInPlace({}, "linux", (path) => path === "/etc/qwen-code/settings.json"), true);
  assert.equal(qwenSystemSettingsInPlace({}, "win32", () => false), false);
  if (qwenSystemSettingsInPlace()) return;
  const cli = fakeCli([{ args: "--output-format stream-json", out: `${TURN.join("\n")}\n` }]);
  try {
    assert.equal((await qwenAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir(), effort: "xhigh" }).done).ok, true);
    const line = cli.env().find((entry) => entry.startsWith("QWEN_CODE_SYSTEM_SETTINGS_PATH="));
    const path = line!.slice("QWEN_CODE_SYSTEM_SETTINGS_PATH=".length);
    assert.match(path, /opensourcebook-qwen-.*settings\.json$/);
    assert.ok(!existsSync(path), "removed when the turn ends");
    assert.ok(!cli.calls()[0]!.includes("effort"), "no flag of its own for it");
    await qwenAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir() }).done;
    assert.ok(!cli.env().some((entry) => entry.startsWith("QWEN_CODE_SYSTEM_SETTINGS_PATH=")), "no effort, no settings file");
  } finally {
    cli.remove();
  }
});

const locked = { access: "full" as const, own: true, connectorPort: 8650 };

test("where its own lock is: a Mac with the system's sandbox program, and nowhere else", () => {
  assert.equal(qwenLockHere("darwin", () => true), true);
  assert.equal(qwenLockHere("darwin", () => false), false);
  assert.equal(qwenLockHere("linux", () => true), false, "its sandbox there is a container, or leaves MCP out");
  assert.equal(qwenLockHere("win32", () => true), false);
  assert.deepEqual(qwenAdapter({ platform: "darwin", sandboxExec: true }).ownLock, { note: QWEN_OWN });
  assert.equal(qwenAdapter({ sandboxExec: false }).ownLock, undefined);
  assert.equal(qwenAdapter({ platform: "linux" }).ownLock, undefined);
});

test("its command line in a workspace held by its own lock: its sandbox on, its shell, files and web approved, the rest still left out", () => {
  const args = qwenArgs({ ...base, workspace: locked }, "/m");
  assert.deepEqual(args.slice(args.indexOf("--sandbox"), args.indexOf("--sandbox") + 2), ["--sandbox", "sandbox-exec"]);
  assert.equal(args[args.indexOf("--approval-mode") + 1], "yolo", "a headless run can't ask");
  assert.ok(args.includes("--safe-mode"));
  const excluded = args[args.indexOf("--exclude-tools") + 1]!.split(",");
  for (const tool of QWEN_WORK_TOOLS) assert.ok(QWEN_OWN_TOOLS.includes(tool) && !excluded.includes(tool), tool);
  for (const tool of ["agent", "skill", "tool_search", "tool_call", "cron_create", "save_memory", "enter_worktree", "send_message"]) assert.ok(excluded.includes(tool), tool);
  assert.equal(excluded.length, QWEN_OWN_TOOLS.length - QWEN_WORK_TOOLS.length);
  // Without its own lock nothing changes: no sandbox flag is needed where no tool of its own is offered.
  for (const workspace of [undefined, { access: "files" as const, connectorPort: 1 }, { access: "full" as const, connectorPort: 1 }]) {
    const plain = qwenArgs({ ...base, ...(workspace ? { workspace } : {}) }, "/m");
    assert.ok(!plain.includes("--sandbox") && !plain.includes("yolo"));
    assert.deepEqual(plain[plain.indexOf("--exclude-tools") + 1]!.split(","), QWEN_OWN_TOOLS);
  }
});

test("its instructions: Open Sourcebook's replace its own, or are added to them when the turn keeps the agent's own", () => {
  const kept = qwenArgs({ ...base, keepAgentPrompt: true }, "/m");
  assert.equal(kept[kept.indexOf("--append-system-prompt") + 1], base.systemPrompt);
  assert.ok(!qwenArgs(base, "/m").includes("--append-system-prompt"));
  assert.equal(qwenEnv(undefined, { QWEN_SYSTEM_MD: "/theirs.md" }).QWEN_SYSTEM_MD, undefined, "nor a prompt file of the person's in place of its own");
});

test("its environment never decides about the sandbox in place of the turn", () => {
  const env = qwenEnv("/s", { PATH: "/usr/bin", SANDBOX: "sandbox-exec", QWEN_SANDBOX: "false", SEATBELT_PROFILE: "permissive-open", QWEN_SANDBOX_PROXY_COMMAND: "sh x", QWEN_SANDBOX_NET: "host", BUILD_SANDBOX: "1", QWEN_RUNTIME_DIR: "/theirs", QWEN_HOME: "/their/qwen" });
  for (const key of ["SANDBOX", "QWEN_SANDBOX", "SEATBELT_PROFILE", "QWEN_SANDBOX_PROXY_COMMAND", "QWEN_SANDBOX_NET", "BUILD_SANDBOX", "QWEN_RUNTIME_DIR"]) assert.equal(env[key], undefined, key);
  assert.equal(env.QWEN_HOME, "/their/qwen", "where it keeps its sign-in is its own business");
  assert.deepEqual(qwenLockEnv({ runtime: "/o/runtime", tmp: "/o/tmp" }), { SEATBELT_PROFILE: QWEN_LOCK_PROFILE, QWEN_RUNTIME_DIR: "/o/runtime", TMPDIR: "/o/tmp/", TMP: "/o/tmp", TEMP: "/o/tmp" });
});

// A macOS sandbox profile, of macOS paths: not built on Windows.
test("its sandbox profile: the folder to write, what is named beside it and its own folder to read, the rest of the home folder shut", { skip: process.platform === "win32" }, () => {
  const profile = qwenLockProfile({ bin: "/opt/qwen/bin/qwen", cwd: "/osb-test/p/osb/job/work", own: "/t/own", home: "/osb-test/p", connectorPort: 8650, env: { PATH: "/usr/bin" }, reach: { write: ["/osb-test/p/osb/job/work"], folders: ["/osb-test/p/osb/job/sources"], files: ["/osb-test/p/osb/job/README.md"] } });
  // A home folder that is not there, so it is named as given (/home is another path on a Mac).
  const lines = profile.split("\n");
  assert.ok(lines.includes('(deny file-read* file-write* (subpath "/osb-test/p") (subpath "/Volumes") (subpath "/Users/Shared"))'));
  assert.ok(lines.includes('(deny file-write* (subpath "/"))'));
  const reads = lines.find((line) => line.startsWith("(allow file-read* (subpath"))!;
  for (const path of ["/osb-test/p/osb/job/sources", "/osb-test/p/osb/job/README.md", "/osb-test/p/.qwen"]) assert.ok(reads.includes(`(subpath "${path}")`), path);
  assert.ok(lines.includes('(allow file-read* file-write* (subpath "/osb-test/p/osb/job/work") (subpath "/t/own"))'), "writes: the folder and the turn's own, nothing else");
  assert.ok(lines.includes(String.raw`(allow file-read* file-write* (regex "^/osb-test/p/\\.qwen/oauth_creds\\."))`), "only the file its own sign-in renews");
  assert.equal(lines.at(-1), '(deny file-write* (subpath "/osb-test/p/osb/job/work/.qwen"))', "the profile itself can't be changed from inside");
  assert.ok(lines.includes('(allow network-outbound (remote ip "localhost:8650"))'));
  // Where the person keeps Qwen Code's folder elsewhere, that one is opened.
  assert.ok(qwenLockProfile({ bin: "qwen", cwd: "/w", own: "/o", home: "/osb-test/p", connectorPort: 1, env: { QWEN_HOME: "/elsewhere/qwen" } }).includes('(subpath "/elsewhere/qwen")'));
  assert.equal(qwenLockFile("/w"), join("/w", ".qwen", "sandbox-macos-opensourcebook.sb"));
});

test("its sandbox profile for real: writes held to the folder, the profile's own folder and the home folder shut", { skip: process.platform !== "darwin" || !existsSync(SANDBOX_EXEC) }, () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-qwen-home-")));
  const own = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-qwen-own-")));
  try {
    const work = join(home, "osb", "job", "work");
    mkdirSync(join(work, ".qwen"), { recursive: true });
    mkdirSync(join(home, "osb", "job", "sources"));
    mkdirSync(join(home, ".qwen"));
    writeFileSync(join(home, "osb", "job", "sources", "a.txt"), "a source");
    writeFileSync(join(home, ".qwen", "settings.json"), "{}");
    writeFileSync(join(home, "private.txt"), "theirs");
    const file = qwenLockFile(work);
    writeFileSync(file, qwenLockProfile({ bin: "/usr/bin/true", cwd: work, own, home, connectorPort: 1, env: { PATH: "/usr/bin:/bin" }, reach: { write: [work], folders: [join(home, "osb", "job", "sources")], files: [] } }));
    const holds = (command: string) => spawnSync(SANDBOX_EXEC, ["-f", file, "/bin/sh", "-c", command], { cwd: work, env: { PATH: "/usr/bin:/bin", HOME: home }, timeout: 20_000 }).status === 0;
    if (!holds("true")) return; // Already inside a sandbox (it can't be nested): nothing to try here.
    assert.ok(holds("echo x > in.txt && cat in.txt"), "the folder is its own");
    assert.ok(holds(`echo x > ${own}/t.txt`), "and the turn's own folder");
    assert.ok(holds("cat ../sources/a.txt"), "what is named beside it is read");
    assert.ok(!holds("echo x > ../sources/b.txt"), "never written");
    assert.ok(!holds("echo x > ../out.txt"));
    assert.ok(!holds(`echo x > ${home}/out.txt`));
    assert.ok(!holds(`cat ${home}/private.txt`), "nothing else of the home folder is read");
    assert.ok(holds(`cat ${home}/.qwen/settings.json`), "its own settings and sign-in are read");
    assert.ok(!holds(`echo x > ${home}/.qwen/settings.json`), "never written");
    assert.ok(holds(`echo x > ${home}/.qwen/oauth_creds.json`), "but the file its sign-in renews");
    assert.ok(!holds("echo x > .qwen/settings.json"));
    assert.ok(!holds(`echo x > ${file}`), "the profile can't be changed from inside");
    assert.ok(!holds("mv .qwen .qwen-old"), "nor moved aside");
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(own, { recursive: true, force: true });
  }
});

/** A stand-in for Qwen Code that says (or not) that it entered its sandbox, then answers; it notes its arguments and environment. */
function sandboxedCli(dir: string, enters: boolean): string {
  const bin = join(dir, "qwen");
  const out = join(dir, "out");
  writeFileSync(out, `${TURN.join("\n")}\n`);
  writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$@" > '${dir}/args'\nenv > '${dir}/env'\ncat > /dev/null\n${enters ? `echo 'using macos seatbelt (profile: ${QWEN_LOCK_PROFILE}) ...' >&2\nsleep 0.2\n` : ""}cat '${out}'\nsleep 1\n`);
  chmodSync(bin, 0o755);
  return bin;
}

test("a turn held by its own lock: the profile in its folder, its state in the turn's own, and stopped if it never entered the sandbox", { skip: process.platform === "win32" }, async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-qwen-lock-")));
  const work = join(dir, "work");
  mkdirSync(work);
  try {
    const own: string[] = [];
    const spec = { ...base, cwd: work, keepAgentPrompt: true, workspace: { ...locked, reach: { write: [work], folders: [], files: [] } }, onOwnTool: (what: string) => own.push(what) };
    const end = await qwenAdapter({ bin: sandboxedCli(dir, true), sandboxExec: true }).run(spec).done;
    assert.equal(end.ok, true, end.detail);
    assert.equal(end.text, "Done.");
    const profile = readFileSync(qwenLockFile(work), "utf8");
    assert.ok(profile.includes(`(subpath "${work}")`) && profile.endsWith(`(deny file-write* (subpath "${join(work, ".qwen")}"))`));
    const env = readFileSync(join(dir, "env"), "utf8").split("\n");
    assert.ok(env.includes(`SEATBELT_PROFILE=${QWEN_LOCK_PROFILE}`));
    const runtime = env.find((line) => line.startsWith("QWEN_RUNTIME_DIR="))!.slice("QWEN_RUNTIME_DIR=".length);
    assert.match(runtime, /opensourcebook-qwen-.*\/runtime$/);
    assert.ok(profile.includes(`(subpath "${join(runtime, "..")}")`), "its state is in a folder the profile opens");
    assert.ok(!existsSync(runtime), "removed when the turn ends");
    assert.ok(!env.some((line) => line.startsWith("QWEN_SYSTEM_MD=")), "its own instructions kept");
    const args = readFileSync(join(dir, "args"), "utf8").split("\n");
    assert.ok(args.includes("sandbox-exec") && args.includes("yolo") && args.includes("--append-system-prompt"));

    // It answers without having said it entered the sandbox: stopped, and never a reply.
    const loose = await qwenAdapter({ bin: sandboxedCli(dir, false), sandboxExec: true }).run(spec).done;
    assert.deepEqual({ ok: loose.ok, problem: loose.problem, detail: loose.detail }, { ok: false, problem: "error", detail: QWEN_LOCK_BROKE });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a workspace it can't be held in is refused, never run loose", async () => {
  const cli = fakeCli([{ args: "--output-format stream-json", out: `${TURN.join("\n")}\n` }]);
  try {
    // No sandbox here, a workspace without its own lock, or its file tools only: none of them is a way to run it.
    for (const [adapter, workspace] of [
      [qwenAdapter({ bin: cli.bin, sandboxExec: false }), locked],
      [qwenAdapter({ bin: cli.bin, sandboxExec: true }), { access: "full" as const, connectorPort: 1 }],
      [qwenAdapter({ bin: cli.bin, sandboxExec: true }), { access: "files" as const, connectorPort: 1 }],
    ] as const) {
      const end = await adapter.run({ ...base, cwd: tmpdir(), workspace }).done;
      assert.deepEqual(end, { ok: false, problem: "error", detail: QWEN_NO_LOCK });
    }
    assert.deepEqual(cli.calls(), [], "never started");
  } finally {
    cli.remove();
  }
});

test("its own tools in the log: each call with what it touched, never Open Sourcebook's", () => {
  const own: string[] = [];
  const calls = { type: "assistant", parent_tool_use_id: null, message: { role: "assistant", content: [
    { type: "tool_use", id: "a", name: "run_shell_command", input: { command: "ls -la", description: "List" } },
    { type: "tool_use", id: "b", name: "read_file", input: { file_path: "/w/notes.md" } },
    { type: "tool_use", id: "c", name: "mcp__opensourcebook__reply", input: { text: "hi" } },
  ] } };
  readQwenLine(JSON.stringify(calls), {}, (what) => own.push(what));
  assert.deepEqual(own, ["run_shell_command ls -la", "read_file /w/notes.md"]);
  readQwenLine(JSON.stringify(calls), {});
});

/** A home folder of the test's own, with `files` (paths under it, joined with node:path) written in it. */
function qwenHome(files: Record<string, string>): string {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-qwen-signin-"));
  for (const [path, text] of Object.entries(files)) {
    const parts = path.split("/");
    mkdirSync(join(home, ...parts.slice(0, -1)), { recursive: true });
    writeFileSync(join(home, ...parts), text);
  }
  return home;
}

test("whether it can answer: the provider its settings name and that provider's key or sign-in, only by presence", () => {
  const onModel = (env: Record<string, string> = {}) => JSON.stringify({ security: { auth: { selectedType: "openai" } }, model: { name: "deepseek-v4-pro", baseUrl: "https://api.deepseek.com/v1" }, modelProviders: { openai: [{ id: "deepseek-v4-pro", envKey: "DEEPSEEK_API_KEY", baseUrl: "https://api.deepseek.com/v1" }] }, env });
  const picked = (way: string) => JSON.stringify({ security: { auth: { selectedType: way } } });
  const cases: Array<[string, Record<string, string>, NodeJS.ProcessEnv, ReturnType<typeof qwenSignIn>]> = [
    ["nothing set up", {}, {}, { signedIn: false }],
    ["its model's key in its settings' env", { ".qwen/settings.json": onModel({ DEEPSEEK_API_KEY: "k" }) }, {}, { apiKey: true }],
    ["its model's key left empty", { ".qwen/settings.json": onModel({ DEEPSEEK_API_KEY: " " }) }, {}, { signedIn: false }],
    ["its model's key in the environment", { ".qwen/settings.json": onModel() }, { DEEPSEEK_API_KEY: "k" }, { apiKey: true }],
    ["its model's key in its .env", { ".qwen/settings.json": onModel(), ".qwen/.env": "DEEPSEEK_API_KEY=\"k\"\n" }, {}, { apiKey: true }],
    ["its model's key in ~/.env", { ".qwen/settings.json": onModel(), ".env": "DEEPSEEK_API_KEY=k\n" }, {}, { apiKey: true }],
    ["its model's key nowhere, another key set", { ".qwen/settings.json": onModel() }, { OPENAI_API_KEY: "k" }, { signedIn: false }],
    ["an OpenAI-style provider on its usual key", { ".qwen/settings.json": picked("openai") }, { OPENAI_API_KEY: "k" }, { apiKey: true }],
    ["a key in its settings", { ".qwen/settings.json": JSON.stringify({ security: { auth: { selectedType: "anthropic", apiKey: "k" } } }) }, {}, { apiKey: true }],
    ["Qwen's subscription, signed in", { ".qwen/settings.json": picked("qwen-subscription"), ".qwen/subscription_credentials.json": "{\"tokens\":{}}" }, {}, { signedIn: true }],
    ["Qwen's subscription, not signed in", { ".qwen/settings.json": picked("qwen-subscription") }, {}, { signedIn: false }],
    ["Qwen's free sign-in, which it ended", { ".qwen/settings.json": picked("qwen-oauth") }, {}, { signedIn: false }],
    ["a provider not known here", { ".qwen/settings.json": picked("something-new") }, {}, {}],
    ["settings that are not JSON", { ".qwen/settings.json": "{ nope" }, {}, {}],
    ["no settings, a provider in the environment", {}, { OPENAI_API_KEY: "k", OPENAI_MODEL: "m", OPENAI_BASE_URL: "https://x" }, { apiKey: true }],
  ];
  for (const [what, files, env, expected] of cases) {
    const home = qwenHome(files);
    try {
      assert.deepEqual(qwenSignIn(env, home), expected, what);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }
  const other = qwenHome({ "elsewhere/settings.json": JSON.stringify({ security: { auth: { selectedType: "qwen-subscription" } } }), "elsewhere/subscription_credentials.json": "{}" });
  try {
    assert.deepEqual(qwenSignIn({ QWEN_HOME: join(other, "elsewhere") }, other), { signedIn: true }, "its folder where QWEN_HOME says");
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});

test("its info says on a key, signed in, signed out or not known, and nothing it signs in with", async () => {
  const cli = fakeCli([{ args: "--version", out: "0.29.4\n" }]);
  const secret = "sk-qwen-SECRET-5678";
  const onKey = qwenHome({ ".qwen/settings.json": JSON.stringify({ security: { auth: { selectedType: "openai" } }, env: { OPENAI_API_KEY: secret } }) });
  const signedIn = qwenHome({ ".qwen/settings.json": JSON.stringify({ security: { auth: { selectedType: "qwen-subscription" } } }), ".qwen/subscription_credentials.json": JSON.stringify({ tokens: { access_token: secret } }) });
  const unknown = qwenHome({ ".qwen/settings.json": JSON.stringify({ security: { auth: { selectedType: "something-new" } } }) });
  try {
    const info = async (home: string) => qwenAdapter({ bin: cli.bin, home, env: {} }).info();
    assert.equal((await info(onKey)).apiKey, true);
    assert.equal((await info(signedIn)).signedIn, true);
    const told = await info(unknown);
    assert.ok(!("signedIn" in told) && !("apiKey" in told), "not known");
    for (const home of [onKey, signedIn]) assert.ok(!JSON.stringify(await info(home)).includes(secret), "never what it signs in with");
  } finally {
    cli.remove();
    for (const home of [onKey, signedIn, unknown]) rmSync(home, { recursive: true, force: true });
  }
});
