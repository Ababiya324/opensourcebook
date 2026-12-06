/**
 * Qwen Code: its command line, the MCP config and environment a turn gets, what it says about itself, how a turn runs
 * and ends, and reading its stream-json events. The events are in the shape Qwen Code 0.29.4 wrote them in real turns.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { classifyQwen, QWEN_NOTE, QWEN_OWN_TOOLS, qwenAdapter, qwenArgs, qwenEffortSettings, qwenEnv, qwenMcpConfig, qwenSystemSettingsInPlace, readQwenLine } from "../src/agents/qwen.ts";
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
  const cli = fakeCli([{ args: "--version", out: "0.29.4\n" }]);
  try {
    assert.deepEqual(await qwenAdapter({ bin: cli.bin }).info(), { installed: true, version: "0.29.4", note: QWEN_NOTE });
    assert.deepEqual(cli.calls(), ["--version"]);
  } finally {
    cli.remove();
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
