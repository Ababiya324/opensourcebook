/**
 * Google's Gemini CLI: its command line, the policy, settings and environment a turn gets, what it says about itself,
 * how a turn runs and ends, and reading its stream-json events. The events are in the shape Gemini CLI 0.72.0 wrote them
 * in a turn against a stand-in model.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { classifyGemini, GEMINI_NOTE, geminiAdapter, geminiArgs, geminiEnv, geminiPolicy, geminiSettings, readGeminiLine } from "../src/agents/gemini.ts";
import { installForPlatform } from "../src/agents/types.ts";
import { fakeCli } from "./fake-cli.ts";

const base = { turnId: "t1", systemPrompt: "You are Open Sourcebook's chat.", prompt: "hi", cwd: "/tmp/opensourcebook-agent-x", mcp: { name: "opensourcebook", url: "http://127.0.0.1:8650/mcp/t1", headers: { Authorization: "Bearer s3cret" } } };

const at = "2026-12-05T19:00:00.000Z";
const TURN = [
  { type: "init", timestamp: at, session_id: "s1", model: "gemini-3.5-flash" },
  { type: "message", timestamp: at, role: "user", content: "hi\n" },
  { type: "message", timestamp: at, role: "assistant", content: "Let me ", delta: true },
  { type: "message", timestamp: at, role: "assistant", content: "answer.", delta: true },
  { type: "tool_use", timestamp: at, tool_name: "mcp_opensourcebook_reply", tool_id: "c1", parameters: { text: "pong" } },
  { type: "tool_result", timestamp: at, tool_id: "c1", status: "success", output: "ok" },
  { type: "message", timestamp: at, role: "assistant", content: "Done.", delta: true },
  { type: "result", timestamp: at, status: "success", stats: { total_tokens: 260, input_tokens: 250, output_tokens: 10, cached: 50, input: 200, duration_ms: 34, tool_calls: 1, models: { "gemini-3.8-flash": { total_tokens: 260, input_tokens: 250, output_tokens: 10, cached: 50, input: 200 } } } },
].map((event) => JSON.stringify(event));

const QUOTA = [
  { type: "init", timestamp: at, session_id: "s2", model: "gemini-3.1-pro-preview" },
  { type: "result", timestamp: at, status: "error", error: { type: "Error", message: "[API Error: You have exhausted your capacity on this model. Your quota will reset after 2h.] RESOURCE_EXHAUSTED" }, stats: { total_tokens: 0, input_tokens: 0, output_tokens: 0, cached: 0, input: 0, duration_ms: 0, tool_calls: 0, models: {} } },
].map((event) => JSON.stringify(event));

test("its command line: stream-json, the turn's policy at the top tier, no extensions, only Open Sourcebook's server, its model", () => {
  const args = geminiArgs({ ...base, model: "flash" }, "/tmp/g/policy");
  assert.deepEqual(args.slice(0, 2), ["--output-format", "stream-json"]);
  assert.equal(args[args.indexOf("--admin-policy") + 1], "/tmp/g/policy");
  assert.equal(args[args.indexOf("--extensions") + 1], "none");
  assert.equal(args[args.indexOf("--allowed-mcp-server-names") + 1], "opensourcebook");
  assert.equal(args[args.indexOf("--approval-mode") + 1], "default");
  assert.equal(args[args.indexOf("--model") + 1], "flash");
  assert.ok(!args.includes("--yolo") && !args.includes("-p"), "never every tool approved; the prompt goes on stdin");
  assert.ok(!geminiArgs(base, "/p").includes("--model"), "its own default model");
});

test("its policy: every tool refused, every tool of Open Sourcebook's server allowed above that", () => {
  const policy = geminiPolicy("opensourcebook");
  const rules = policy.split("[[rule]]").slice(1);
  assert.equal(rules.length, 2);
  assert.match(rules[0]!, /toolName = "\*"\ndecision = "deny"\npriority = 100/);
  assert.match(rules[1]!, /toolName = "\*"\nmcpName = "opensourcebook"\ndecision = "allow"\npriority = 200/);
});

test("its settings for a turn: Open Sourcebook's MCP server, the only one allowed, and none of its hooks, skills or context files", () => {
  assert.deepEqual(geminiSettings(base), {
    mcpServers: { opensourcebook: { httpUrl: base.mcp.url, headers: base.mcp.headers, trust: true, timeout: 900_000 } },
    mcp: { allowed: ["opensourcebook"] },
    general: { enableAutoUpdate: false, enableAutoUpdateNotification: false },
    context: { fileName: [] },
    hooksConfig: { enabled: false },
    skills: { enabled: false },
  });
});

test("its settings at an effort: a thinking level for its Gemini 3 models and a budget for its Gemini 2.5 ones, added to its own", () => {
  const thinking = (effort: string) => {
    const overrides = (geminiSettings({ ...base, effort }).modelConfigs as { customOverrides: { match: { model: string }; modelConfig: { generateContentConfig: { thinkingConfig: unknown } } }[] }).customOverrides;
    return overrides.map((o) => [o.match.model, o.modelConfig.generateContentConfig.thinkingConfig]);
  };
  assert.deepEqual(thinking("low"), [["chat-base-3", { thinkingLevel: "LOW" }], ["chat-base-2.5", { thinkingBudget: 1024 }]]);
  assert.deepEqual(thinking("high"), [["chat-base-3", { thinkingLevel: "HIGH" }], ["chat-base-2.5", { thinkingBudget: 24576 }]]);
  assert.equal(geminiSettings(base).modelConfigs, undefined, "no effort, its own thinking");
  assert.ok(!("overrides" in (geminiSettings({ ...base, effort: "low" }).modelConfigs as object)), "never its own overrides replaced");
});

test("its environment: Open Sourcebook's system prompt, the turn's folder trusted, never Open Sourcebook's own settings or every tool approved", () => {
  const env = geminiEnv("/tmp/g/system.md", { PATH: "/usr/bin", OPENSOURCEBOOK_CONNECTOR_TOKEN: "x", GEMINI_YOLO: "1", GEMINI_API_KEY: "theirs" });
  assert.equal(env.GEMINI_SYSTEM_MD, "/tmp/g/system.md");
  assert.equal(env.GEMINI_CLI_TRUST_WORKSPACE, "true");
  assert.equal(env.OPENSOURCEBOOK_CONNECTOR_TOKEN, undefined);
  assert.equal(env.GEMINI_YOLO, undefined);
  assert.equal(env.GEMINI_API_KEY, "theirs", "how it signs in is its own business, as in any shell of theirs");
});

test("what it says about itself: not installed, or its version and how it answers; its models, defaults, install and sign-in", async () => {
  const adapter = geminiAdapter({ bin: "/nonexistent/gemini" });
  assert.deepEqual(await adapter.info(), { installed: false });
  assert.equal(adapter.signIn, "/nonexistent/gemini");
  assert.equal(adapter.signInCommand, undefined, "its sign-in asks in a terminal");
  assert.equal(adapter.maker, "google");
  assert.deepEqual(adapter.models!.map((m) => [m.id, m.tier]), [["auto", undefined], ["flash-lite", "fast"], ["flash", "balanced"], ["pro", "strong"]]);
  assert.deepEqual(adapter.defaultModels, { chat: "flash", work: "pro" });
  assert.deepEqual(adapter.efforts!.map((e) => [e.id, e.weight]), [["low", "light"], ["high", "high"]]);
  assert.equal(adapter.defaultEfforts, undefined, "none passed unless picked");
  assert.equal(installForPlatform(adapter.install!, "win32").command, "npm install -g @google/gemini-cli");
  assert.equal(installForPlatform(adapter.install!, "darwin").command, "npm install -g @google/gemini-cli");
  const cli = fakeCli([{ args: "--version", out: "0.72.0\n" }]);
  try {
    assert.deepEqual(await geminiAdapter({ bin: cli.bin }).info(), { installed: true, version: "0.72.0", note: GEMINI_NOTE });
    assert.deepEqual(cli.calls(), ["--version"], "never asked about, nor reading, its sign-in");
  } finally {
    cli.remove();
  }
});

test("a turn: the prompt on stdin, the turn's settings written in its folder and removed, its last words, tokens and model", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "opensourcebook-gemini-test-"));
  const cli = fakeCli([{ args: "--output-format stream-json", out: `${TURN.join("\n")}\n` }]);
  try {
    const end = await geminiAdapter({ bin: cli.bin }).run({ ...base, cwd, prompt: "/memory show" }).done;
    assert.deepEqual(end, { ok: true, text: "Done.", model: "gemini-3.8-flash", tokensIn: 250, inputTokens: 200, tokensOut: 10, cacheReadTokens: 50 });
    assert.deepEqual(cli.stdins(), [" /memory show"], "a leading / is sent as words, not one of its commands");
    const args = cli.calls()[0]!.split(" ");
    assert.match(args[args.indexOf("--admin-policy") + 1]!, /opensourcebook-gemini-/);
    assert.ok(!existsSync(args[args.indexOf("--admin-policy") + 1]!), "its own folder is removed when the turn ends");
    assert.ok(!existsSync(join(cwd, ".gemini")), "its settings are removed from the turn's folder");
    const env = cli.env();
    assert.ok(env.some((line) => /^GEMINI_SYSTEM_MD=.*opensourcebook-gemini-.*system\.md$/.test(line)));
  } finally {
    cli.remove();
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("a turn's end: asked to sign in, out of quota, missing, or another error in its own words", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "opensourcebook-gemini-test-"));
  const signedOut = fakeCli([{ args: "--output-format", out: "\nOpening authentication page in your browser. Do you want to continue? [Y/n]: " }]);
  const limited = fakeCli([{ args: "--output-format", out: `${QUOTA.join("\n")}\n`, code: 1 }]);
  try {
    const asked = await geminiAdapter({ bin: signedOut.bin }).run({ ...base, cwd }).done;
    assert.equal(asked.ok, false);
    assert.equal(asked.problem, "agentSignedOut");
    const refused = await geminiAdapter({ bin: limited.bin }).run({ ...base, cwd }).done;
    assert.equal(refused.problem, "agentLimit");
    assert.match(refused.said!, /exhausted your capacity/);
    assert.equal((await geminiAdapter({ bin: "/nonexistent/gemini" }).run({ ...base, cwd }).done).problem, "agentMissing");
  } finally {
    signedOut.remove();
    limited.remove();
    rmSync(cwd, { recursive: true, force: true });
  }
  assert.equal(classifyGemini(41, undefined, ""), "agentSignedOut");
  assert.equal(classifyGemini(1, "FatalAuthenticationError", "boom"), "agentSignedOut");
  assert.equal(classifyGemini(1, undefined, "API key not valid. Please pass a valid API key."), "agentSignedOut");
  assert.equal(classifyGemini(1, undefined, "status 429 Too Many Requests"), "agentLimit");
  assert.equal(classifyGemini(1, undefined, "boom"), "error");
});

test("its events: the words since its last tool call, put together from their pieces, the model that answered, and its tokens", () => {
  const seen: Parameters<typeof readGeminiLine>[1] = {};
  for (const line of ["Loaded cached credentials.", ...TURN]) readGeminiLine(line, seen);
  assert.deepEqual(seen, { model: "gemini-3.8-flash", text: "Done.", status: "success", tokensIn: 250, inputTokens: 200, cacheReadTokens: 50, tokensOut: 10 });
  const failed: Parameters<typeof readGeminiLine>[1] = {};
  for (const line of QUOTA) readGeminiLine(line, failed);
  assert.equal(failed.status, "error");
  assert.equal(failed.model, "gemini-3.1-pro-preview", "no model answered, so the one it started with");
});
