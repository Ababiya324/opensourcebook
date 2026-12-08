/** The Claude Code adapter's command line and its reading of the stream, without running the CLI. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { CLAUDE_ON_KEY, claudeAdapter, claudeArgs, claudeInput, claudeProjectFolder, readLine, signedInFrom, ToolInputs } from "../src/agents/claude.ts";
import { agentBins, createDefaultAgents } from "../src/agents/registry.ts";
import { claudeLimited, fakeCli, nodeProgram } from "./fake-cli.ts";

const spec = {
  turnId: "t1",
  systemPrompt: "You are Open Sourcebook's chat.",
  prompt: "hi",
  model: "haiku",
  effort: "low",
  cwd: "/tmp/opensourcebook-agent-x",
  mcp: { name: "opensourcebook", url: "http://127.0.0.1:8650/mcp/t1", headers: { Authorization: "Bearer secret" } },
};

test("boxes the agent in: no built-in tools, only Open Sourcebook's MCP server and tools, no prompts, no settings or saved session", () => {
  const args = claudeArgs(spec);
  const after = (flag: string) => args[args.indexOf(flag) + 1];
  assert.ok(args.includes("-p"));
  assert.equal(after("--tools"), "");
  assert.ok(args.includes("--strict-mcp-config"));
  assert.deepEqual(JSON.parse(after("--mcp-config")!), { mcpServers: { opensourcebook: { type: "http", url: spec.mcp.url, headers: spec.mcp.headers } } });
  assert.equal(after("--allowedTools"), "mcp__opensourcebook");
  assert.equal(after("--permission-mode"), "dontAsk");
  assert.equal(after("--setting-sources"), "");
  assert.ok(args.includes("--no-session-persistence"));
  assert.ok(args.includes("--disable-slash-commands"));
  assert.equal(after("--system-prompt"), spec.systemPrompt);
  assert.ok(!args.includes("--append-system-prompt"));
  // A turn that keeps the agent's own instructions adds Open Sourcebook's to them instead.
  const kept = claudeArgs({ ...spec, keepAgentPrompt: true });
  assert.equal(kept[kept.indexOf("--append-system-prompt") + 1], spec.systemPrompt);
  assert.ok(!kept.includes("--system-prompt"));
  assert.equal(after("--model"), "haiku");
  assert.equal(after("--effort"), "low");
  assert.ok(!args.includes(spec.prompt), "the prompt goes on stdin");

  const fileArgs = claudeArgs(spec, "/tmp/sys.txt");
  assert.equal(fileArgs[fileArgs.indexOf("--system-prompt-file") + 1], "/tmp/sys.txt");
  assert.ok(!fileArgs.includes("--system-prompt"));
  const keptFileArgs = claudeArgs({ ...spec, keepAgentPrompt: true }, "/tmp/sys.txt");
  assert.equal(keptFileArgs[keptFileArgs.indexOf("--append-system-prompt-file") + 1], "/tmp/sys.txt");
  assert.ok(!keptFileArgs.includes("--append-system-prompt"));
});

test("reads the model, the final words, tokens and a refused rate limit from the stream", () => {
  const seen: Parameters<typeof readLine>[1] = {};
  readLine(JSON.stringify({ type: "system", subtype: "init", model: "claude-haiku-5-5" }), seen);
  readLine("not json", seen);
  readLine(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Done.", total_cost_usd: 0.0125, usage: { input_tokens: 4, cache_read_input_tokens: 1000, cache_creation_input_tokens: 250, output_tokens: 40 } }), seen);
  assert.deepEqual(seen, { model: "claude-haiku-5-5", resultOk: true, text: "Done.", tokensIn: 1254, inputTokens: 4, cacheReadTokens: 1000, cacheWriteTokens: 250, tokensOut: 40, costUsd: 0.0125 });

  const limited: Parameters<typeof readLine>[1] = {};
  readLine(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "rejected" } }), limited);
  readLine(JSON.stringify({ type: "result", subtype: "success", is_error: true, result: "You've hit your limit" }), limited);
  assert.equal(limited.rateLimited, true);
  assert.equal(limited.resultOk, false);
  assert.equal(limited.tokensIn, undefined, "no usage object leaves tokens undefined");
  assert.equal(limited.costUsd, undefined);

  const firstCall: Parameters<typeof readLine>[1] = {};
  readLine(JSON.stringify({ type: "assistant", message: { model: "claude-sonnet-5-5", usage: { input_tokens: 10, cache_creation_input_tokens: 25000, cache_read_input_tokens: 0 } } }), firstCall);
  readLine(JSON.stringify({ type: "assistant", message: { usage: { input_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 25000 } } }), firstCall);
  assert.equal(firstCall.firstTokensIn, 25010, "keeps the first model call's input tokens");
  assert.equal(firstCall.model, "claude-sonnet-5-5", "falls back to assistant message model");

  const fromIterations: Parameters<typeof readLine>[1] = {};
  readLine(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Done.", usage: { input_tokens: 8, cache_creation_input_tokens: 12000, cache_read_input_tokens: 12000, output_tokens: 20, iterations: [{ input_tokens: 3, cache_creation_input_tokens: 12000, cache_read_input_tokens: 0 }] } }), fromIterations);
  assert.equal(fromIterations.firstTokensIn, 12003);
  assert.equal(fromIterations.tokensIn, 24008);
  assert.equal(fromIterations.inputTokens, 8);
  assert.equal(fromIterations.cacheWriteTokens, 12000);
  assert.equal(fromIterations.cacheReadTokens, 12000);
  assert.equal(fromIterations.costUsd, undefined);
});

test("hands on the input of a call to Open Sourcebook's tools while it is written, and only with drafts asked for", () => {
  assert.ok(!claudeArgs(spec).includes("--include-partial-messages"));
  assert.ok(claudeArgs({ ...spec, onDraft: () => undefined }).includes("--include-partial-messages"));
  const drafts: Array<[string, string]> = [];
  const inputs = new ToolInputs("opensourcebook", (tool, input) => drafts.push([tool, input]));
  const event = (body: unknown) => JSON.stringify({ type: "stream_event", event: body });
  const seen: Parameters<typeof readLine>[1] = {};
  readLine(event({ type: "message_start" }), seen, inputs);
  readLine(event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }), seen, inputs);
  readLine(event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Let me answer." } }), seen, inputs);
  readLine(event({ type: "content_block_start", index: 1, content_block: { type: "tool_use", name: "mcp__opensourcebook__reply", input: {} } }), seen, inputs);
  readLine(event({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"blocks": [{"kind"' } }), seen, inputs);
  readLine(event({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: ': "paragraph", "text": "Hi' } }), seen, inputs);
  readLine(event({ type: "content_block_stop", index: 1 }), seen, inputs);
  readLine(event({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "late" } }), seen, inputs);
  readLine(event({ type: "content_block_start", index: 2, content_block: { type: "tool_use", name: "Bash", input: {} } }), seen, inputs);
  readLine(event({ type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: "{}" } }), seen, inputs);
  assert.deepEqual(drafts, [
    ["reply", '{"blocks": [{"kind"'],
    ["reply", '{"blocks": [{"kind": "paragraph", "text": "Hi'],
  ]);
});

test("its sign-in is read past a notice printed around the JSON, and nothing is guessed from other words", () => {
  assert.deepEqual(signedInFrom('Update available: 2.2.0\n{\n  "loggedIn": false,\n  "authMethod": "none"\n}\n'), { signedIn: false });
  assert.deepEqual(signedInFrom('{"loggedIn":true}\nwarning: something'), { signedIn: true });
  assert.deepEqual(signedInFrom("Not logged in"), {});
  assert.deepEqual(signedInFrom(""), {});
});

const RESULT = `${JSON.stringify({ type: "system", subtype: "init", model: "claude-haiku-5-5" })}\n${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Done.", usage: { input_tokens: 4, output_tokens: 5 } })}\n`;

test("what it says about itself: not installed, not signed in, ready, and ready on the person's API key", async () => {
  assert.deepEqual(await claudeAdapter({ bin: "/nonexistent/claude" }).info(), { installed: false });
  const out = fakeCli([{ args: "--version", out: "2.1.0 (Claude Code)\n" }, { args: "auth status --json", out: '{"loggedIn":false,"authMethod":"none"}\n', code: 1 }]);
  const inn = fakeCli([{ args: "--version", out: "2.1.0 (Claude Code)\n" }, { args: "auth status --json", out: '{"loggedIn":true}\n' }]);
  try {
    assert.deepEqual(await claudeAdapter({ bin: out.bin }).info(), { installed: true, version: "2.1.0", signedIn: false });
    assert.deepEqual(await claudeAdapter({ bin: out.bin, apiKey: "sk-ant-fake" }).info(), { installed: true, version: "2.1.0", signedIn: false, apiKey: true, note: CLAUDE_ON_KEY });
    assert.deepEqual(await claudeAdapter({ bin: inn.bin, apiKey: "sk-ant-fake" }).info(), { installed: true, version: "2.1.0", signedIn: true }, "signed in, it answers with its own login");
  } finally {
    out.remove();
    inn.remove();
  }
});

test("a turn runs on its own login as it has it; on the person's key only when it is not signed in; never with Open Sourcebook's settings", async () => {
  const saved = process.env.OPENSOURCEBOOK_CONNECTOR_TOKEN;
  process.env.OPENSOURCEBOOK_CONNECTOR_TOKEN = "connector-token";
  const inn = fakeCli([{ args: "auth status --json", out: '{"loggedIn":true}\n' }, { args: "-p", out: RESULT }]);
  const out = fakeCli([{ args: "auth status --json", out: '{"loggedIn":false}\n', code: 1 }, { args: "-p", out: RESULT }]);
  try {
    const own = await claudeAdapter({ bin: inn.bin, apiKey: "sk-ant-fake" }).run({ ...spec, cwd: tmpdir() }).done;
    assert.deepEqual(own, { ok: true, text: "Done.", model: "claude-haiku-5-5", tokensIn: 4, inputTokens: 4, tokensOut: 5 });
    assert.ok(!inn.env().some((line) => line.startsWith("ANTHROPIC_API_KEY=") || line.startsWith("OPENSOURCEBOOK_")));
    assert.ok(inn.env().includes("ENABLE_TOOL_SEARCH=false"));
    assert.deepEqual(inn.stdins().slice(-1), ["hi"]);
    await claudeAdapter({ bin: out.bin, apiKey: "sk-ant-fake" }).run({ ...spec, cwd: tmpdir() }).done;
    assert.ok(out.env().includes("ANTHROPIC_API_KEY=sk-ant-fake"));
    // Without a key it is never asked whether it is signed in before a turn: it just runs.
    const plain = fakeCli([{ args: "-p", out: RESULT }]);
    await claudeAdapter({ bin: plain.bin }).run({ ...spec, cwd: tmpdir() }).done;
    assert.deepEqual(plain.calls().map((c) => c.split(" ")[0]), ["-p"]);
    const m = /--system-prompt-file\s+(\S+)/.exec(plain.calls()[0]!);
    assert.ok(m, "run passes system prompt via --system-prompt-file");
    assert.equal(existsSync(dirname(m[1]!)), false, "temporary prompt directory is cleaned up after exit");
    plain.remove();
  } finally {
    if (saved === undefined) delete process.env.OPENSOURCEBOOK_CONNECTOR_TOKEN;
    else process.env.OPENSOURCEBOOK_CONNECTOR_TOKEN = saved;
    inn.remove();
    out.remove();
  }
});

test("a turn out of usage ends as a limit, with the reset the stream gave and the CLI's own words for it, and nothing more", async () => {
  const resetsAt = Math.floor(Date.parse("2026-11-18T14:00:00.000Z") / 1000);
  const both = fakeCli([{ args: "-p", out: claudeLimited("You've hit your limit · resets 3pm (Europe/Berlin)", resetsAt), code: 1 }]);
  const words = fakeCli([{ args: "-p", out: claudeLimited("You've hit your limit · resets 3pm (Europe/Berlin)"), code: 1 }]);
  const none = fakeCli([{ args: "-p", out: claudeLimited("You've hit your limit"), code: 1 }]);
  try {
    const end = await claudeAdapter({ bin: both.bin }).run({ ...spec, cwd: tmpdir() }).done;
    assert.equal(end.problem, "agentLimit");
    assert.deepEqual(end.limit, { resetsAt: "2026-11-18T14:00:00.000Z", resets: "3pm (Europe/Berlin)" });
    assert.deepEqual((await claudeAdapter({ bin: words.bin }).run({ ...spec, cwd: tmpdir() }).done).limit, { resets: "3pm (Europe/Berlin)" });
    const silent = await claudeAdapter({ bin: none.bin }).run({ ...spec, cwd: tmpdir() }).done;
    assert.equal(silent.problem, "agentLimit");
    assert.equal(silent.limit, undefined, "no reset is made up");
  } finally {
    both.remove();
    words.remove();
    none.remove();
  }
});

test("the registry: every agent once, Claude Code, Codex, OpenCode, Antigravity, Cursor, GitHub Copilot, Gemini CLI, Qwen Code, Mistral Vibe and a pasted API key by default, each key only to its own provider's agents", () => {
  const agents = createDefaultAgents({}, { anthropic: "sk-ant-fake" });
  assert.deepEqual(agents.list().map((a) => a.id), ["claude", "codex", "opencode", "antigravity", "cursor", "copilot", "gemini", "qwen", "vibe", "apikey"]);
  assert.equal(agents.get("claude")!.boxing!.unready(), undefined);
  assert.notEqual(agents.get("codex")!.boxing!.unready(), undefined, "an Anthropic key is not Codex's");
  assert.equal(agents.get("opencode")!.boxing, undefined);
  assert.notEqual(agents.get("antigravity")!.boxing!.unready(), undefined, "an Anthropic key is not Antigravity's");
  assert.equal(agents.get("cursor")!.boxing, undefined);
  assert.equal(agents.get("copilot")!.boxing, undefined);
  assert.throws(() => agents.register(agents.get("claude")!), /already registered/);
  assert.equal(agents.get("nope"), undefined);
});

test("each agent's program is found by its own <ID>_BIN, and only a registered agent's", () => {
  assert.deepEqual(agentBins({ CLAUDE_BIN: " /opt/claude ", CODEX_BIN: "", OPENCODE_BIN: "/opt/opencode", OTHER_BIN: "/x" }), { claude: "/opt/claude", opencode: "/opt/opencode" });
  assert.equal((createDefaultAgents({ claude: "/opt/claude" }).get("claude")!.signIn), "/opt/claude auth login");
});

test("the sign-in button starts the agents' own sign-in where it finishes in the browser by itself: Claude Code's, Codex's, Cursor's, Copilot's, OpenCode's, Gemini CLI's and Mistral Vibe's", () => {
  const agents = createDefaultAgents({ claude: "/opt/claude", codex: "/opt/codex" });
  assert.deepEqual(agents.get("claude")!.signInCommand!(), { bin: "/opt/claude", args: ["auth", "login"] });
  assert.deepEqual(agents.get("codex")!.signInCommand!(), { bin: "/opt/codex", args: ["login"] });
  assert.deepEqual(agents.get("cursor")!.signInCommand!().args, ["login"]);
  assert.deepEqual(agents.get("copilot")!.signInCommand!().args, ["login"]);
  for (const other of ["opencode", "antigravity", "gemini", "qwen", "vibe"]) assert.equal(agents.get(other)!.signInCommand, undefined, `${other} has no one command that finishes in the browser by itself`);
  // OpenCode's are several, one per account it can use, each only printing its page and waiting.
  const opencode = createDefaultAgents({ opencode: "/opt/opencode" }).get("opencode")!;
  assert.deepEqual(
    opencode.signInChoices!.map((c) => [c.id, c.label, c.command()]),
    [
      ["opencode", "OpenCode account (Zen and Go)", { bin: "/opt/opencode", args: ["auth", "login", "opencode", "--method", "device", "--standalone"], printsOnly: true }],
      ["chatgpt", "ChatGPT", { bin: "/opt/opencode", args: ["auth", "login", "openai", "--method", "chatgpt-browser", "--standalone"], printsOnly: true }],
      ["github-copilot", "GitHub Copilot", { bin: "/opt/opencode", args: ["auth", "login", "github-copilot", "--method", "device", "--answer", "deploymentType=github.com", "--standalone"], printsOnly: true }],
    ],
  );
  // Gemini CLI's and Mistral Vibe's go through their own Agent Client Protocol programs.
  const more = createDefaultAgents({ gemini: "/opt/gemini", vibe: "/opt/vibe" });
  assert.deepEqual(more.get("gemini")!.signInAcp!(), { bin: "/opt/gemini", args: ["--acp"], methodId: "oauth-personal" });
  assert.deepEqual(more.get("vibe")!.signInAcp!(), { bin: join("/opt", "vibe-acp"), args: [], methodId: "browser-auth" });
  for (const other of ["antigravity", "qwen"]) {
    const a = agents.get(other)!;
    assert.equal(a.signInChoices ?? a.signInAcp, undefined, `${other} asks something in a terminal, so it keeps the terminal line`);
  }
});

test("claudeAdapter tags its model tiers, effort weights, and high work effort", () => {
  const adapter = claudeAdapter();
  assert.deepEqual(adapter.defaultModels, { chat: "haiku", work: "sonnet" });
  assert.deepEqual(adapter.defaultEfforts, { work: "high" });
  assert.deepEqual(
    adapter.models!.map((m) => [m.id, m.tier]),
    [["haiku", "fast"], ["sonnet", "balanced"], ["opus", "strong"]],
  );
  assert.deepEqual(
    adapter.efforts!.map((e) => [e.id, e.weight]),
    [["low", "light"], ["medium", "medium"], ["high", "high"], ["xhigh", "max"], ["max", "max"]],
  );
});

test("a folder held by its own lock: every tool of its own, its sandbox on with no way around it, and what is beside the folder read only", () => {
  const reach = { write: ["/jobs/j1/work"], folders: ["/jobs/j1/sources"], files: ["/jobs/j1/README.md", "/people/a/paper.pdf"] };
  const args = claudeArgs({ ...spec, cwd: "/jobs/j1/work", workspace: { access: "full", own: true, connectorPort: 1, reach } });
  const after = (flag: string) => args[args.indexOf(flag) + 1] ?? "";
  assert.ok(!args.includes("--restricted"));
  assert.ok(!args.includes("--tools"), "its own tools are all there");
  const settings = JSON.parse(after("--settings"));
  const { filesystem, ...sandbox } = settings.sandbox;
  assert.deepEqual(sandbox, { enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false, failIfUnavailable: true });
  assert.ok(filesystem.denyWrite.includes("/jobs/j1/sources"));
  assert.ok(filesystem.denyWrite.includes("/people/a"), "a source's own folder is never written");
  assert.ok(!filesystem.denyWrite.includes("/jobs/j1"), "the folder that holds the work stays writable to the work");
  assert.ok(settings.permissions.deny.includes("Edit(//jobs/j1/sources/**)"));
  assert.ok(after("--allowedTools").split(",").includes("Bash"));
  assert.equal(after("--permission-mode"), "dontAsk");
});

test("each call to one of its own tools is reported in one short line, never one to Open Sourcebook's", () => {
  const heard: string[] = [];
  const seen = {};
  const content = [
    { type: "tool_use", name: "Read", input: { file_path: "/jobs/j1/sources/src_1-paper.pdf" } },
    { type: "tool_use", name: "Bash", input: { command: "pdftoppm -r 150 -f 3 -l 3 ../sources/src_1-paper.pdf work/p3" } },
    { type: "tool_use", name: "mcp__opensourcebook__write_beat", input: { beat: "s1" } },
  ];
  readLine(JSON.stringify({ type: "assistant", message: { content } }), seen, undefined, (w) => heard.push(w));
  assert.deepEqual(heard, ["Read /jobs/j1/sources/src_1-paper.pdf", "Bash pdftoppm -r 150 -f 3 -l 3 ../sources/src_1-paper.pdf work/p3"]);
});

test("its own lock is offered where its sandbox runs, macOS and Linux, and not on Windows", () => {
  assert.ok(claudeAdapter({ platform: "darwin" }).ownLock);
  assert.ok(claudeAdapter({ platform: "linux" }).ownLock);
  assert.equal(claudeAdapter({ platform: "win32" }).ownLock, undefined);
});

/** A Claude Code stand-in that makes the project folder the real one makes for the directory it runs in, then answers. */
function projectMakingCli(dir: string, sessionId?: string): string {
  return nodeProgram(
    dir,
    "claude",
    `const fs = require("fs"), path = require("path");
const config = process.env.CLAUDE_CONFIG_DIR || path.join(process.env.HOME || "", ".claude");
const project = path.join(config, "projects", process.cwd().replace(/[^a-zA-Z0-9]/g, "-"));
fs.mkdirSync(path.join(project, "memory"), { recursive: true });
fs.writeFileSync(path.join(project, "memory", "note.md"), "what it worked on");
process.stdout.write(JSON.stringify({ type: "system", subtype: "init", ${sessionId ? `session_id: ${JSON.stringify(sessionId)}, ` : ""}model: "claude-haiku-5-5" }) + "\\n");
process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Done.", usage: { input_tokens: 4, output_tokens: 1 } }) + "\\n");
`,
  );
}

test("the folder Claude Code makes for a directory is named from its real path, every other character a dash", () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-claude-name-")));
  try {
    const work = join(base, "sub_dir.with space", "UPPER");
    mkdirSync(work, { recursive: true });
    const real = realpathSync(work);
    const folder = claudeProjectFolder(join(base, "config"), work);
    assert.equal(folder, join(base, "config", "projects", real.replace(/[^a-zA-Z0-9]/g, "-")));
    assert.match(folder, /-sub-dir-with-space-UPPER$/);
    if (process.platform !== "win32") {
      assert.equal(claudeProjectFolder("/config", "/nowhere/a.b c_d/UPPER"), "/config/projects/-nowhere-a-b-c-d-UPPER");
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("a turn removes the project folder Claude Code made for its directory, and never one that was there before it", async () => {
  const saved = process.env.CLAUDE_CONFIG_DIR;
  const base = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-claude-projects-")));
  const config = join(base, "config");
  const work = join(base, "jobs", "j1", "work");
  const elsewhere = join(base, "config", "projects", "-a-different-project");
  mkdirSync(work, { recursive: true });
  mkdirSync(elsewhere, { recursive: true });
  const bin = projectMakingCli(base);
  const folder = claudeProjectFolder(config, work);
  process.env.CLAUDE_CONFIG_DIR = config;
  try {
    assert.equal((await claudeAdapter({ bin }).run({ ...spec, cwd: work }).done).ok, true);
    assert.equal(existsSync(folder), false, "the folder the turn made is gone with it");
    assert.equal(existsSync(elsewhere), true, "another project's folder is untouched");

    // A folder already there is the person's own, or one a turn can still be resumed from: it stays.
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "theirs.jsonl"), "{}\n");
    assert.equal((await claudeAdapter({ bin }).run({ ...spec, cwd: work }).done).ok, true);
    assert.equal(existsSync(join(folder, "theirs.jsonl")), true);
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = saved;
    rmSync(base, { recursive: true, force: true });
  }
});

test("with sessions kept it saves the session, keeps its folder and says the id; off it saves none and removes the folder", async () => {
  const saved = process.env.CLAUDE_CONFIG_DIR;
  const base = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-claude-kept-")));
  const config = join(base, "config");
  const work = join(base, "jobs", "j1", "work");
  mkdirSync(work, { recursive: true });
  const sessionId = "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
  const bin = projectMakingCli(base, sessionId);
  const folder = claudeProjectFolder(config, work);
  process.env.CLAUDE_CONFIG_DIR = config;
  try {
    const off = await claudeAdapter({ bin }).run({ ...spec, cwd: work }).done;
    assert.equal(off.ok, true);
    assert.equal(off.sessionId, undefined, "a session that is not kept is not reported");
    assert.equal(existsSync(folder), false, "off, the folder goes with the turn");
    assert.ok(claudeArgs(spec).includes("--no-session-persistence"));
    assert.ok(!claudeArgs(spec, undefined, true).includes("--no-session-persistence"), "kept, it saves the session");

    const kept = await claudeAdapter({ bin, keepSessions: true }).run({ ...spec, cwd: work }).done;
    assert.equal(kept.ok, true);
    assert.equal(kept.sessionId, sessionId);
    assert.equal(existsSync(join(folder, "memory", "note.md")), true, "kept, the project folder stays");
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = saved;
    rmSync(base, { recursive: true, force: true });
  }
});

test("pictures go in with the prompt as one message on stdin, and a kept session is saved and gone on from by its id", () => {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-claude-images-"));
  try {
    const path = join(dir, "image-1.png");
    writeFileSync(path, Buffer.from("not really a png"));
    assert.equal(claudeInput({ prompt: "What is this?" }), "What is this?", "plain words without pictures");
    const line = JSON.parse(claudeInput({ prompt: "What is this?", images: [{ path, mediaType: "image/png" }] }));
    assert.deepEqual(line, { type: "user", message: { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: Buffer.from("not really a png").toString("base64") } }, { type: "text", text: "What is this?" }] } });
    const withImages = claudeArgs({ ...spec, images: [{ path, mediaType: "image/png" }] });
    assert.equal(withImages[withImages.indexOf("--input-format") + 1], "stream-json");
    assert.deepEqual(withImages.slice(withImages.indexOf("--tools"), withImages.indexOf("--tools") + 2), ["--tools", ""], "its own tools stay off");
    assert.ok(!claudeArgs(spec).includes("--input-format"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const kept = claudeArgs({ ...spec, session: { resume: "6c3d4dd6-1111" } }, undefined, true);
  assert.ok(!kept.includes("--no-session-persistence"), "a kept session is saved");
  assert.equal(kept[kept.indexOf("--resume") + 1], "6c3d4dd6-1111");
  assert.ok(claudeArgs(spec).includes("--no-session-persistence") && !claudeArgs(spec).includes("--resume"));
  assert.equal(claudeAdapter().images, true);
  assert.equal(claudeAdapter().sessions, true);
});
