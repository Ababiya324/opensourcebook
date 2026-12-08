/**
 * Cursor's CLI agent: its command line, the settings and plugin it gets for a turn, what it says about itself, how a
 * turn runs and ends, and reading its JSON events. The events below are in the shape its docs give for
 * `--output-format stream-json` and its own code writes them; the lock below was tried with a real Cursor agent on a Mac
 * (2026.12.04), and these tests keep its command line and settings to what was tried.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { classifyCursor, CURSOR_FILE_TOOLS, CURSOR_FILES, CURSOR_MCP_TOOLS, CURSOR_NOTE, CURSOR_OWN, CURSOR_OWN_TOOLS, cursorAdapter, cursorArgs, cursorConfig, cursorEnv, cursorFolderProblem, cursorHome, cursorMcpRules, cursorOwnTool, cursorPlugin, cursorPrompt, cursorSandbox, cursorSession, parseCursorModels, readCursorLine } from "../src/agents/cursor.ts";
import { fakeCli, nodeProgram } from "./fake-cli.ts";

const base = { turnId: "t1", systemPrompt: "You are Open Sourcebook's chat.", prompt: "hi", cwd: "/tmp/opensourcebook-agent-x", mcp: { name: "opensourcebook", url: "http://127.0.0.1:8650/mcp/t1", headers: { Authorization: "Bearer s3cret" } } };

const sid = "c6b62c6f-7ead-4fd6-9922-e952131177ff";
const TURN = [
  JSON.stringify({ type: "system", subtype: "init", apiKeySource: "login", cwd: "/tmp/opensourcebook-agent-x", session_id: sid, model: "Claude 4.6 Sonnet", permissionMode: "default" }),
  JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: "hi" }] }, session_id: sid }),
  JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Let me answer." }] }, session_id: sid }),
  JSON.stringify({ type: "tool_call", subtype: "started", call_id: "c1", tool_call: { mcpToolCall: { args: { name: "reply", args: { text: "pong" } } } }, session_id: sid }),
  JSON.stringify({ type: "tool_call", subtype: "completed", call_id: "c1", tool_call: { mcpToolCall: { args: { name: "reply" }, result: { success: {} } } }, session_id: sid }),
  JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Done." }] }, session_id: sid }),
  JSON.stringify({ type: "result", subtype: "success", duration_ms: 900, duration_api_ms: 900, is_error: false, result: "Let me answer.Done.", session_id: sid, usage: { inputTokens: 200, outputTokens: 10, cacheReadTokens: 40, cacheWriteTokens: 10 } }),
];

test("its command line: headless JSON events, this folder trusted for the run, Open Sourcebook's plugin approved, and only Open Sourcebook's tools", () => {
  assert.deepEqual(cursorArgs({ ...base, model: "sonnet-4.6" }, "/tmp/c/plugin"), ["--print", "--output-format", "stream-json", "--trust", "--disable-project-configs", "--approve-mcps", "--plugin-dir", "/tmp/c/plugin", "--allowed-tools", "mcp_tool_call,get_mcp_tools_tool_call", "--model", "sonnet-4.6"]);
  assert.ok(!cursorArgs(base, "/p").includes("--model"), "its own default model");
  assert.ok(!cursorArgs(base, "/p").includes(base.prompt), "the prompt goes on stdin");
  assert.ok(!cursorArgs(base, "/p").some((a) => /^(-f|--force|--yolo|--auto-review|--sandbox|--system-prompt)$/.test(a)), "nothing approved wholesale, no sandbox flag without its shell");
});

test("its settings for a turn: approvals by the list only, Open Sourcebook's server's tools allowed, its shell, the web and every file refused", () => {
  const config = cursorConfig(base) as any;
  assert.equal(config.version, 1);
  assert.equal(config.approvalMode, "allowlist");
  assert.deepEqual(config.permissions.allow, ["Mcp(opensourcebook:*)", "Mcp(plugin-plugin-opensourcebook:*)"]);
  for (const rule of ["Shell(*)", "WebFetch(*)", "Read(**)", "Read(/**)", "Write(**)", "Write(/**)"]) assert.ok(config.permissions.deny.includes(rule), rule);
  assert.equal(config.sandbox, undefined);
  assert.deepEqual(config.attribution, { attributeCommitsToAgent: false, attributePRsToAgent: false });
});

test("its plugin for a turn: Open Sourcebook's MCP server and nothing else", () => {
  const plugin = cursorPlugin(base);
  assert.equal(plugin.manifest.name, "opensourcebook-turn");
  assert.deepEqual(plugin.mcp, { mcpServers: { opensourcebook: { url: base.mcp.url, headers: base.mcp.headers } } });
});

test("its prompt: Open Sourcebook's instructions first, then the turn's", () => {
  assert.equal(cursorPrompt(base), "<instructions>\nYou are Open Sourcebook's chat.\n</instructions>\n\nhi");
});

test("its environment: the turn's settings folder, never a browser, never Open Sourcebook's own settings", () => {
  const env = cursorEnv("/tmp/c/config", { PATH: "/usr/bin", OPENSOURCEBOOK_CONNECTOR_TOKEN: "x", OPENSOURCEBOOK_OPENAI_API_KEY: "k", CURSOR_CONFIG_DIR: "/Users/ann/.cursor" });
  assert.equal(env.CURSOR_CONFIG_DIR, "/tmp/c/config");
  assert.equal(env.NO_OPEN_BROWSER, "1");
  assert.equal(env.OPENSOURCEBOOK_CONNECTOR_TOKEN, undefined);
  assert.equal(env.OPENSOURCEBOOK_OPENAI_API_KEY, undefined);
  assert.equal(env.PATH, "/usr/bin");
});

test("what it says about itself: not installed, or its version, whether it is signed in and its models; it has no box", async () => {
  const adapter = cursorAdapter({ bin: "/nonexistent/cursor-agent", platform: "win32" });
  assert.deepEqual(await adapter.info(), { installed: false });
  assert.equal(adapter.boxing, undefined, "never in the box");
  assert.equal(adapter.ownLock, undefined, "its own lock only where it was seen to hold");
  assert.equal(adapter.filesOnly?.note, CURSOR_FILES);
  const status = JSON.stringify({ status: "authenticated", isAuthenticated: true, hasAccessToken: true, hasRefreshToken: true, userInfo: { email: "ann@example.com" } }, null, 2);
  const models = "Available models\n\nauto - Auto (current, default)\nsonnet-4.6 - Claude 4.6 Sonnet\ngpt-6.1\n\nTip: use --model <id> (or /model <id> in interactive mode) to switch.\n";
  const cli = fakeCli([{ args: "--version", out: "2026.11.19-f005e9d\n" }, { args: "status --format json", out: `${status}\n` }, { args: "models", out: models }]);
  try {
    const info = await cursorAdapter({ bin: cli.bin }).info();
    assert.deepEqual(info, { installed: true, version: "2026.11.19-f005e9d", signedIn: true, note: CURSOR_NOTE, models: [{ id: "auto", label: "Auto" }, { id: "sonnet-4.6", label: "Claude 4.6 Sonnet" }, { id: "gpt-6.1", label: "gpt-6.1" }] });
    assert.ok(!JSON.stringify(info).includes("ann@example.com"), "only whether it is signed in is read");
  } finally {
    cli.remove();
  }
  const out = fakeCli([{ args: "--version", out: "2026.11.19\n" }, { args: "status", out: '{"status":"unauthenticated","isAuthenticated":false}\n' }, { args: "models", out: "", code: 1 }]);
  try {
    const info = await cursorAdapter({ bin: out.bin }).info();
    assert.equal(info.signedIn, false);
    assert.equal(info.models, undefined, "no list when it can't say");
  } finally {
    out.remove();
  }
});

test("its models, from `models`, colours or not", () => {
  assert.deepEqual(parseCursorModels(["\u001b[2mAvailable models\u001b[22m", "", "\u001b[32mauto\u001b[39m \u001b[2m- Auto\u001b[22m\u001b[2m (current)\u001b[22m", "No models available for this account."]), [{ id: "auto", label: "Auto" }]);
});

test("a turn: Open Sourcebook's instructions and the prompt on stdin, its settings and plugin written and removed, its last words and tokens", async () => {
  const cli = fakeCli([{ args: "--print", out: `${TURN.join("\n")}\n` }]);
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-cursor-home-"));
  try {
    const end = await cursorAdapter({ bin: cli.bin, home }).run({ ...base, cwd: tmpdir() }).done;
    assert.deepEqual(end, { ok: true, text: "Done.", model: "Claude 4.6 Sonnet", tokensIn: 250, inputTokens: 200, tokensOut: 10, cacheReadTokens: 40, cacheWriteTokens: 10 });
    assert.deepEqual(cli.stdins(), [cursorPrompt(base)]);
    const env = Object.fromEntries(cli.env().map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
    assert.ok(env.CURSOR_CONFIG_DIR!.startsWith(join(home, "turn-")) && env.CURSOR_CONFIG_DIR!.endsWith("config"), "in the connector's own folder, not a temporary one");
    assert.throws(() => readFileSync(join(env.CURSOR_CONFIG_DIR!, "cli-config.json")), "removed when the turn ends");
    const args = cli.calls()[0]!.split(" ");
    assert.match(args[args.indexOf("--plugin-dir") + 1]!, /turn-.*plugin$/);
  } finally {
    cli.remove();
    rmSync(home, { recursive: true, force: true });
  }
});

test("its turns' own folders are in the connector's own folder in the home, never a temporary one its sandbox can write", () => {
  assert.equal(cursorHome("/Users/ann"), join("/Users/ann", ".opensourcebook-agent-connector", "cursor"));
});

test("a turn's end: out of usage, signed out, missing, or another error in its own words", async () => {
  const limited = fakeCli([{ args: "--print", out: "", code: 1 }]);
  try {
    // Its words go to stderr; the stand-in writes nothing there, so this checks the words directly.
    assert.equal(classifyCursor("You've hit your usage limit for this month."), "agentLimit");
    assert.equal(classifyCursor("Error: Not authenticated. Please run cursor-agent login"), "agentSignedOut");
    assert.equal(classifyCursor("Error: Authentication required. Please run 'agent login' first, or set CURSOR_API_KEY"), "agentSignedOut");
    assert.equal(classifyCursor("boom"), "error");
    const failed = await cursorAdapter({ bin: limited.bin }).run({ ...base, cwd: tmpdir() }).done;
    assert.equal(failed.ok, false);
    assert.equal(failed.problem, "error");
    assert.equal((await cursorAdapter({ bin: "/nonexistent/cursor-agent" }).run({ ...base, cwd: tmpdir() }).done).problem, "agentMissing");
  } finally {
    limited.remove();
  }
});

test("its JSON events: the words since the last tool call, the model, the tokens, and a failed result's words", () => {
  const seen: Parameters<typeof readCursorLine>[1] = {};
  for (const line of ["Loading…", ...TURN]) readCursorLine(line, seen);
  assert.equal(seen.text, "Done.");
  assert.equal(seen.model, "Claude 4.6 Sonnet");
  assert.equal(seen.status, "success");
  assert.equal(seen.tokensIn, 250);
  assert.equal(seen.inputTokens, 200);
  assert.equal(seen.tokensOut, 10);
  assert.equal(seen.cacheReadTokens, 40);
  assert.equal(seen.cacheWriteTokens, 10);
  const failed: Parameters<typeof readCursorLine>[1] = {};
  readCursorLine(JSON.stringify({ type: "result", subtype: "error", is_error: true, result: "Model not available on your plan." }), failed);
  assert.equal(failed.status, "error");
  assert.equal(failed.error, "Model not available on your plan.");
});

test("a files-only folder: its file tools offered and its reads kept there, its shell, the web and the rest still off", () => {
  const spec = { ...base, cwd: "/Users/ann/opensourcebook/.data/v1/work", workspace: { access: "files" as const, connectorPort: 8650 } };
  const args = cursorArgs(spec, "/p");
  assert.ok(!args.includes("--sandbox"));
  assert.deepEqual(args[args.indexOf("--allowed-tools") + 1]!.split(","), [...CURSOR_MCP_TOOLS, ...CURSOR_FILE_TOOLS]);
  assert.ok(!/shell|web|task|fetch/.test(args[args.indexOf("--allowed-tools") + 1]!));
  const config = cursorConfig(spec, "/Users/ann/.opensourcebook-agent-connector/cursor/turn-1") as any;
  assert.deepEqual(config.permissions.allow, cursorMcpRules("opensourcebook"));
  assert.ok(!config.permissions.allow.some((rule: string) => /^(Write|Read)\(/.test(rule)), "no rule allows a write: Write(**) would allow one anywhere");
  assert.deepEqual(config.permissions.deny, ["Shell(*)", "WebFetch(*)", "Write(.cursor/**)", "Write(**/.cursor/**)", "Write(/Users/ann/.opensourcebook-agent-connector/cursor/turn-1/**)"]);
  assert.equal(config.sandbox, undefined);
});

const held = (over: Record<string, unknown> = {}) => ({ ...base, cwd: "/Users/ann/osb/.data/v1/work", workspace: { access: "full" as const, own: true, connectorPort: 8650, reach: { write: ["/Users/ann/osb/.data/v1/work"], folders: ["/Users/ann/osb/.data/v1/sources"], files: ["/Users/ann/osb/.data/v1/README.md", "/Users/ann/Papers/a.pdf"] } }, ...over });

test("held by its own lock on a Mac or Linux: its shell, files and web search, with its sandbox on; Windows, where its sandbox is off, files only", () => {
  assert.equal(cursorAdapter({ bin: "/x", platform: "darwin" }).ownLock?.note, CURSOR_OWN);
  assert.equal(cursorAdapter({ bin: "/x", platform: "linux" }).ownLock?.note, CURSOR_OWN);
  assert.equal(cursorAdapter({ bin: "/x", platform: "win32" }).filesOnly?.note, CURSOR_FILES);
  assert.equal(cursorAdapter({ bin: "/x", platform: "win32" }).ownLock, undefined);
  const args = cursorArgs(held(), "/p");
  const tools = args[args.indexOf("--allowed-tools") + 1]!.split(",");
  assert.deepEqual(tools, [...CURSOR_MCP_TOOLS, ...CURSOR_FILE_TOOLS, ...CURSOR_OWN_TOOLS]);
  for (const off of ["web_fetch_tool_call", "task_tool_call", "delete_tool_call", "computer_use_tool_call"]) assert.ok(!tools.includes(off), off);
  assert.deepEqual(args.slice(args.indexOf("--sandbox"), args.indexOf("--sandbox") + 2), ["--sandbox", "enabled"]);
  assert.ok(args.includes("--disable-project-configs"));
});

test("held by its own lock: no rule allows a write; its settings, .cursor and what is beside the folder refused to its file tool; reads beside it read only", () => {
  const config = cursorConfig(held(), "/Users/ann/.opensourcebook-agent-connector/cursor/turn-1") as any;
  assert.equal(config.approvalMode, "allowlist");
  assert.equal(config.autoAcceptWebSearch, true);
  assert.deepEqual(config.permissions.allow, ["Mcp(opensourcebook:*)", "Mcp(plugin-plugin-opensourcebook:*)"]);
  assert.deepEqual(config.permissions.deny, [
    "Write(.cursor/**)",
    "Write(**/.cursor/**)",
    "Write(/Users/ann/.opensourcebook-agent-connector/cursor/turn-1/**)",
    "Write(/Users/ann/osb/.data/v1/sources/**)",
    "Write(/Users/ann/osb/.data/v1/README.md)",
    "Write(/Users/ann/Papers/a.pdf)",
  ]);
  assert.ok(!config.permissions.deny.includes("Shell(*)"));
  assert.deepEqual(config.sandbox, { mode: "enabled", networkAccess: "allow_all" });
  assert.deepEqual(cursorSandbox(held()), { type: "workspace_readwrite", networkPolicy: { default: "allow" }, additionalReadonlyPaths: ["/Users/ann/osb/.data/v1/sources", "/Users/ann/osb/.data/v1/README.md", "/Users/ann/Papers/a.pdf"] });
  assert.deepEqual(cursorSandbox({ ...base, workspace: { access: "full", own: true, connectorPort: 1 } }), { type: "workspace_readwrite", networkPolicy: { default: "allow" } });
});

test("a full workspace not held by its own lock is refused: it has no box", async () => {
  const end = await cursorAdapter({ bin: "/nonexistent/cursor-agent", platform: "darwin" }).run({ ...base, cwd: tmpdir(), workspace: { access: "full", connectorPort: 8650 } }).done;
  assert.equal(end.ok, false);
  assert.match(end.detail!, /no box/);
});

test("pictures go with the prompt, a session is kept in the connector's folder and handed back to the turn that goes on from it", async () => {
  assert.deepEqual(cursorArgs({ ...base, images: [{ path: "/i/a.png", mediaType: "image/png" }, { path: "/i/b.jpg", mediaType: "image/jpeg" }] }, "/p").filter((a, i, all) => a === "--image" || all[i - 1] === "--image"), ["--image", "/i/a.png", "--image", "/i/b.jpg"]);
  assert.deepEqual(cursorArgs({ ...base, session: { resume: sid } }, "/p").slice(-2), ["--resume", sid]);
  assert.equal(cursorSession("/h", "../../etc"), undefined);
  assert.equal(cursorSession("/h", sid), join("/h", "sessions", sid));
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-cursor-home-"));
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-cursor-cli-"));
  // A stand-in that keeps its chats in the settings folder it is given, the way it does, and prints a turn.
  writeFileSync(join(dir, "turn.jsonl"), `${TURN.join("\n")}\n`);
  const bin = nodeProgram(dir, "cursor-agent", `const { mkdirSync, writeFileSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const chats = join(process.env.CURSOR_CONFIG_DIR, "chats", "p", ${JSON.stringify(sid)});
mkdirSync(chats, { recursive: true });
writeFileSync(join(chats, "store.db"), "kept " + process.argv.slice(2).join(" "));
process.stdout.write(readFileSync(${JSON.stringify(join(dir, "turn.jsonl"))}));
`);
  try {
    const first = await cursorAdapter({ bin, home }).run({ ...base, cwd: tmpdir(), session: {} }).done;
    assert.equal(first.sessionId, sid);
    assert.match(readFileSync(join(home, "sessions", sid, "p", sid, "store.db"), "utf8"), /^kept /);
    const none = await cursorAdapter({ bin, home }).run({ ...base, cwd: tmpdir() }).done;
    assert.equal(none.sessionId, undefined, "kept only when the turn asks");
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

test("a files-only folder holding a link out of it, or a .cursor folder, is refused at the start", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-cursor-folder-")));
  const work = join(root, "work");
  try {
    mkdirSync(join(work, "skills"), { recursive: true });
    writeFileSync(join(work, "skills", "a.md"), "x");
    assert.equal(cursorFolderProblem(work), undefined);
    symlinkSync("/etc", join(work, "held"));
    assert.equal(cursorFolderProblem(work, false), undefined, "held by its own lock, a link is fine: its file tool follows it and is refused");
    unlinkSync(join(work, "held"));
    mkdirSync(join(work, ".cursor"));
    assert.match(cursorFolderProblem(work)!, /\.cursor/);
    rmSync(join(work, ".cursor"), { recursive: true });
    writeFileSync(join(root, "outside.txt"), "x");
    symlinkSync(join(root, "outside.txt"), join(work, "out"));
    const end = await cursorAdapter({ bin: "/nonexistent/cursor-agent" }).run({ ...base, cwd: work, workspace: { access: "files", connectorPort: 8650 } }).done;
    assert.equal(end.ok, false);
    assert.match(end.detail!, /links that lead out/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("it offers no effort of its own: a model's effort is in the model's id, which goes as picked", () => {
  assert.equal(cursorAdapter({ bin: "/nonexistent/cursor-agent" }).efforts, undefined);
  assert.deepEqual(cursorArgs({ ...base, model: "grok-4.7-high", effort: "low" }, "/p").slice(-2), ["--model", "grok-4.7-high"]);
});

test("its sign-in starts from the button: its own login, which ends in the browser by itself", () => {
  assert.deepEqual(cursorAdapter({ bin: "/opt/cursor-agent" }).signInCommand!(), { bin: "/opt/cursor-agent", args: ["login"] });
});

test("its own tools in a folder: each call goes to the log as it starts, Open Sourcebook's own never", () => {
  assert.equal(cursorOwnTool({ readToolCall: { args: { path: "/work/skills/teaching/SKILL.md" } } }), "read /work/skills/teaching/SKILL.md");
  assert.equal(cursorOwnTool({ grepToolCall: { args: { pattern: "KIWI", path: "." } } }), "grep .");
  assert.equal(cursorOwnTool({ shellToolCall: { args: { command: "ls -la" } } }), "shell ls -la");
  assert.equal(cursorOwnTool({ updateTodosToolCall: { args: { todos: [] } } }), "updateTodos");
  assert.equal(cursorOwnTool({ function: { name: "custom", arguments: JSON.stringify({ url: "https://example.org" }) } }), "custom https://example.org");
  assert.equal(cursorOwnTool({ mcpToolCall: { args: { name: "reply" } } }), undefined);
  assert.equal(cursorOwnTool({ getMcpToolsToolCall: { args: {} } }), undefined);
  assert.equal(cursorOwnTool(undefined), undefined);
  const heard: string[] = [];
  const seen: Parameters<typeof readCursorLine>[1] = {};
  for (const line of TURN) readCursorLine(line, seen, (what) => heard.push(what));
  readCursorLine(JSON.stringify({ type: "tool_call", subtype: "started", call_id: "c2", tool_call: { readToolCall: { args: { path: "notes.md" } } } }), seen, (what) => heard.push(what));
  readCursorLine(JSON.stringify({ type: "tool_call", subtype: "completed", call_id: "c2", tool_call: { readToolCall: { args: { path: "notes.md" }, result: {} } } }), seen, (what) => heard.push(what));
  assert.deepEqual(heard, ["read notes.md"], "once, as it starts");
});
