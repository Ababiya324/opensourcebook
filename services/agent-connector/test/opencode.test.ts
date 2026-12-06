/**
 * OpenCode: its command line and the settings it gets for a turn, what it says about itself, how a turn runs and
 * ends, and reading its JSON events. The events below are in the format OpenCode 2.2.6 wrote on this Mac, once
 * against a stand-in model with Open Sourcebook's MCP server and once on a free model past its free use (ids shortened).
 */
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { classifyOpenCode, fileReference, linksOut, modelName, OPENCODE_EFFORTS, OPENCODE_FILES, OPENCODE_NOTE, openCodeAdapter, openCodeArgs, openCodeConfig, openCodeEnv, readOpenCodeLine, readOpenCodeModels, variantUnavailable } from "../src/agents/opencode.ts";
import { fakeCli } from "./fake-cli.ts";

const base = { turnId: "t1", systemPrompt: "You are Open Sourcebook's chat.", prompt: "hi", cwd: "/tmp/opensourcebook-agent-x", mcp: { name: "opensourcebook", url: "http://127.0.0.1:8650/mcp/t1", headers: { Authorization: "Bearer s3cret" } } };

const TURN = [
  '{"type":"step_start","timestamp":1794947594451,"sessionID":"ses_1","part":{"id":"prt_1","sessionID":"ses_1","messageID":"msg_1","type":"step-start"}}',
  '{"type":"tool_use","timestamp":1794947594492,"sessionID":"ses_1","part":{"partID":"prt_2","sessionID":"ses_1","messageID":"msg_1","type":"tool","id":"call_1","tool":"opensourcebook_reply","state":{"status":"completed","input":{"text":"pong"},"output":"Sent.","title":"opensourcebook_reply"}}}',
  '{"type":"step_finish","timestamp":1794947594497,"sessionID":"ses_1","part":{"id":"prt_3","type":"step-finish","reason":"tool-calls","cost":0,"tokens":{"input":100,"output":10,"reasoning":0,"cache":{"read":0,"write":0}}}}',
  '{"type":"step_start","timestamp":1794947594518,"sessionID":"ses_1","part":{"id":"prt_4","type":"step-start"}}',
  '{"type":"text","timestamp":1794947594527,"sessionID":"ses_1","part":{"id":"prt_5","type":"text","text":"Done.","time":{"start":1794947594522,"end":1794947594527}}}',
  '{"type":"step_finish","timestamp":1794947594538,"sessionID":"ses_1","part":{"id":"prt_6","type":"step-finish","reason":"stop","cost":0,"tokens":{"input":120,"output":2,"reasoning":0,"cache":{"read":30,"write":0}}}}',
];

const FREE_LIMIT = [
  '{"type":"step_start","timestamp":1794947517066,"sessionID":"ses_2","part":{"id":"prt_1","type":"step-start"}}',
  '{"type":"error","timestamp":1794947517074,"sessionID":"ses_2","error":{"type":"provider.free-limit","message":"Free usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models.","status":429,"retryAfterMs":12483000}}',
];

test("its command line: a private server of its own, JSON events, Open Sourcebook's agent, kept out of its session lists, the model as OpenCode names it", () => {
  assert.deepEqual(openCodeArgs({ ...base, model: "opencode__big-pickle" }), ["run", "--standalone", "--format", "json", "--agent", "opensourcebook", "--archived", "-m", "opencode/big-pickle"]);
  assert.ok(!openCodeArgs(base).includes("-m"), "its own default model");
  assert.ok(!openCodeArgs(base).includes(base.prompt), "the prompt goes on stdin");
  assert.equal(modelName("anthropic__claude-sonnet"), "anthropic/claude-sonnet");
});

test("its effort goes on the model as its variant; no effort names no variant", () => {
  const adapter = openCodeAdapter({ bin: "/nonexistent/opencode" });
  assert.deepEqual(adapter.efforts, OPENCODE_EFFORTS);
  assert.deepEqual(adapter.efforts!.map((e) => e.id), ["low", "medium", "high", "xhigh", "max"]);
  assert.equal(adapter.defaultEfforts, undefined, "a variant only when one is picked");
  assert.deepEqual(openCodeArgs({ ...base, model: "opencode-go__deepseek-v4.1-flash", effort: "high" }).slice(-2), ["-m", "opencode-go/deepseek-v4.1-flash#high"]);
  assert.deepEqual(openCodeArgs({ ...base, model: "opencode-go__deepseek-v4.1-flash" }).slice(-2), ["-m", "opencode-go/deepseek-v4.1-flash"]);
  assert.ok(!openCodeArgs({ ...base, model: "opencode__big-pickle" }).some((arg) => arg.includes("#")));
});

test("an effort the model has no variant for ends the turn saying which effort and which model; an effort with no model is refused before it starts", async () => {
  const VARIANT = '{"type":"error","timestamp":1796552631133,"sessionID":"ses_3","error":{"type":"provider.no-route","message":"Variant unavailable for opencode-go/deepseek-v4.1-flash: medium"}}';
  const plain = 'OpenCode\'s model deepseek-v4.1-flash (opencode-go) has no "medium" effort. Pick another effort for it, or no effort.';
  assert.equal(variantUnavailable("Variant unavailable for opencode-go/deepseek-v4.1-flash: medium"), plain);
  assert.equal(variantUnavailable("Free usage limit reached"), undefined);
  const cli = fakeCli([{ args: "run --standalone", out: `${VARIANT}\n`, code: 1 }]);
  try {
    const end = await openCodeAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir(), model: "opencode-go__deepseek-v4.1-flash", effort: "medium" }).done;
    assert.equal(end.ok, false);
    assert.equal(end.problem, "error");
    assert.equal(end.said, plain);
    assert.ok(cli.calls()[0]!.includes("opencode-go/deepseek-v4.1-flash#medium"));
    const noModel = await openCodeAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir(), effort: "high" }).done;
    assert.equal(noModel.ok, false);
    assert.match(noModel.said ?? "", /"high" effort only with a model picked/);
    assert.equal(cli.calls().length, 1, "never started");
  } finally {
    cli.remove();
  }
});

test("its settings for a turn: only Open Sourcebook's MCP server, every tool refused but Open Sourcebook's, Open Sourcebook's prompt as the agent's own by a file, no sharing or title call", () => {
  const config = openCodeConfig(base, "/tmp/x/opensourcebook.md") as any;
  assert.deepEqual(config.mcp.servers.opensourcebook, { type: "remote", url: base.mcp.url, headers: base.mcp.headers, oauth: false, codemode: false, timeout: { execution: 900_000 } });
  assert.deepEqual(Object.keys(config.mcp.servers), ["opensourcebook"]);
  const agent = config.agents.opensourcebook;
  assert.equal(agent.system, "{file:/tmp/x/opensourcebook.md}", "the prompt is a file OpenCode reads, not text in its settings");
  assert.ok(!JSON.stringify(config).includes(base.systemPrompt), "the prompt itself is not in the settings");
  assert.equal(config.instructions, undefined);
  // The last rule that matches wins: everything refused, then Open Sourcebook's tools allowed.
  assert.deepEqual(agent.permissions, [
    { action: "*", resource: "*", effect: "deny" },
    { action: "opensourcebook_*", resource: "*", effect: "allow" },
  ]);
  assert.equal(config.share, "disabled");
  assert.equal(config.websearch, false);
  assert.deepEqual(config.agents.title, { disabled: true });
  // Keeping OpenCode's own prompt, Open Sourcebook's is added as an instructions file instead.
  const kept = openCodeConfig({ ...base, keepAgentPrompt: true }, "/tmp/x/opensourcebook.md") as any;
  assert.equal(kept.agents.opensourcebook.system, undefined);
  assert.deepEqual(kept.instructions, ["/tmp/x/opensourcebook.md"]);
  const env = openCodeEnv(base, { PATH: "/usr/bin", OPENSOURCEBOOK_CONNECTOR_TOKEN: "x", OPENSOURCEBOOK_ANTHROPIC_API_KEY: "k" }, "/tmp/x/opensourcebook.md");
  assert.deepEqual(JSON.parse(env.OPENCODE_CONFIG_CONTENT!), config);
  assert.equal(env.OPENCODE_DISABLE_PROJECT_CONFIG, "1");
  assert.equal(env.OPENCODE_DISABLE_CLAUDE_CODE, "1");
  assert.equal(env.OPENSOURCEBOOK_CONNECTOR_TOKEN, undefined);
  assert.equal(env.OPENSOURCEBOOK_ANTHROPIC_API_KEY, undefined);
});

test("a file reference names its path with forward slashes, which Windows takes as well", () => {
  assert.equal(fileReference("/tmp/x/opensourcebook.md"), "{file:/tmp/x/opensourcebook.md}");
  assert.equal(fileReference("C:\\Users\\ann\\AppData\\Local\\Temp\\opensourcebook-opencode-ab12\\opensourcebook.md"), "{file:C:/Users/ann/AppData/Local/Temp/opensourcebook-opencode-ab12/opensourcebook.md}");
});

/** The folders a turn makes for its prompt, as named in the system's temporary folder. */
const promptFolders = () => readdirSync(tmpdir()).filter((name) => name.startsWith("opensourcebook-opencode-"));

test("a system prompt as large as the agents get stays out of the environment and the command line, in a file of the turn's own that is gone after it", { skip: process.platform === "win32" && "a shell script stands in for OpenCode" }, async () => {
  // Quotes, backslashes, new lines and a reference of its own: all of it must come through the file as it is.
  const big = `${'He said "go" \\ and {file:/etc/passwd}\n'.repeat(5_000)}end`;
  assert.ok(big.length > 150_000);
  for (const keepAgentPrompt of [false, true]) {
    const dir = mkdtempSync(join(tmpdir(), "opensourcebook-opencode-fake-"));
    const bin = join(dir, "opencode");
    // Reads the settings from its environment, copies the file they name while it runs, and writes what it was given.
    writeFileSync(
      bin,
      `#!/bin/sh
printf '%s\n' "$@" > "${dir}/argv"
printf '%s' "$OPENCODE_CONFIG_CONTENT" > "${dir}/config.json"
node -e '
const c = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT);
const a = c.agents.opensourcebook.system ?? "";
const file = a.startsWith("{file:") ? a.slice(6, -1) : c.instructions[0];
require("node:fs").copyFileSync(file, process.argv[1] + "/seen.md");
require("node:fs").writeFileSync(process.argv[1] + "/mode", (require("node:fs").statSync(file).mode & 0o777).toString(8));
' "${dir}"
cat >/dev/null
echo '{"type":"step_finish","part":{"tokens":{"input":1,"output":1}}}'
`,
    );
    chmodSync(bin, 0o755);
    const before = new Set(promptFolders());
    try {
      const end = await openCodeAdapter({ bin }).run({ ...base, systemPrompt: big, keepAgentPrompt, cwd: tmpdir() }).done;
      assert.equal(end.ok, true, JSON.stringify(end));
      assert.equal(readFileSync(join(dir, "seen.md"), "utf8"), big, "the file holds the prompt as it is");
      assert.equal(readFileSync(join(dir, "mode"), "utf8"), "600", "only the person's own account reads it");
      const config = readFileSync(join(dir, "config.json"), "utf8");
      assert.ok(config.length < 4_000, `the environment holds ${config.length} characters of settings, not the prompt`);
      assert.ok(!config.includes("He said"), "the prompt is not in the environment");
      assert.ok(!readFileSync(join(dir, "argv"), "utf8").includes("He said"), "nor on the command line");
      const named = keepAgentPrompt ? JSON.parse(config).instructions[0] : /^\{file:(.*)\}$/.exec(JSON.parse(config).agents.opensourcebook.system)![1]!;
      assert.match(named, /opensourcebook-opencode-[^/]+\/opensourcebook\.md$/);
      assert.ok(!existsSync(named), "the file is gone once the turn has ended");
      assert.deepEqual(promptFolders().filter((name) => !before.has(name)), [], "no folder of the turn's own is left");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("the folder of a turn's own is removed when the turn is stopped or the program is missing", async () => {
  const before = new Set(promptFolders());
  const missing = await openCodeAdapter({ bin: "/nonexistent/opencode" }).run({ ...base, cwd: tmpdir() }).done;
  assert.equal(missing.problem, "agentMissing");
  const cli = fakeCli([{ args: "run --standalone", out: "" }]);
  try {
    const turn = openCodeAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir() });
    turn.kill();
    await turn.done;
  } finally {
    cli.remove();
  }
  assert.deepEqual(promptFolders().filter((name) => !before.has(name)), []);
});

test("what it says about itself: not installed, or ready with the models it offers and how it answers; it has no box", async () => {
  const adapter = openCodeAdapter({ bin: "/nonexistent/opencode" });
  assert.deepEqual(await adapter.info(), { installed: false });
  assert.equal(adapter.boxing, undefined, "work that asks for a workspace runs with Open Sourcebook's tools only");
  const cli = fakeCli([{ args: "--version", out: "opencode v2.2.6\n" }, { args: "models --standalone", out: "opencode/big-pickle\nopencode/gpt-5.5\nlocal/llama3:8b\nnot a model\n" }]);
  try {
    assert.deepEqual(await openCodeAdapter({ bin: cli.bin }).info(), {
      installed: true,
      version: "2.2.6",
      note: OPENCODE_NOTE,
      models: [
        { id: "opencode__big-pickle", label: "big-pickle" },
        { id: "opencode__gpt-5.5", label: "gpt-5.5" },
      ],
    });
    assert.ok(!cli.calls().some((c) => c.startsWith("auth")), "never its credential list");
  } finally {
    cli.remove();
  }
  assert.deepEqual(readOpenCodeModels(["a/b", "x"]), [{ id: "a__b", label: "b" }]);
});

test("a turn ends with its last words and its tokens; a refusal it exits 0 on is still a failure", async () => {
  const ok = fakeCli([{ args: "run --standalone", out: `${TURN.join("\n")}\n` }]);
  const limited = fakeCli([{ args: "run --standalone", out: `${FREE_LIMIT.join("\n")}\n` }]);
  try {
    const end = await openCodeAdapter({ bin: ok.bin }).run({ ...base, cwd: tmpdir() }).done;
    assert.deepEqual(end, { ok: true, text: "Done.", tokensIn: 250, inputTokens: 220, cacheReadTokens: 30, cacheWriteTokens: 0, tokensOut: 12, costUsd: 0 });
    assert.deepEqual(ok.stdins(), ["hi"]);
    assert.ok(ok.env().some((line) => line.startsWith("OPENCODE_CONFIG_CONTENT=")));
    const refused = await openCodeAdapter({ bin: limited.bin }).run({ ...base, cwd: tmpdir() }).done;
    assert.equal(refused.ok, false);
    assert.equal(refused.problem, "agentLimit");
    const missing = await openCodeAdapter({ bin: "/nonexistent/opencode" }).run({ ...base, cwd: tmpdir() }).done;
    assert.equal(missing.problem, "agentMissing");
  } finally {
    ok.remove();
    limited.remove();
  }
});

test("its JSON events: tokens over every step, the last words, an error and why", () => {
  const seen: Parameters<typeof readOpenCodeLine>[1] = {};
  for (const line of ["INFO starting", ...TURN]) readOpenCodeLine(line, seen);
  assert.deepEqual(seen, { sessionId: "ses_1", steps: 2, tokensIn: 250, inputTokens: 220, cacheReadTokens: 30, cacheWriteTokens: 0, tokensOut: 12, costUsd: 0, text: "Done." });
  const priced: Parameters<typeof readOpenCodeLine>[1] = {};
  readOpenCodeLine('{"type":"step_finish","part":{"cost":0.0012,"tokens":{"input":50,"output":10,"reasoning":5,"cache":{"read":100,"write":20}}}}', priced);
  readOpenCodeLine('{"type":"step_finish","part":{"cost":0.0008,"tokens":{"input":10,"output":2,"cache":{"read":150,"write":0}}}}', priced);
  assert.deepEqual(priced, { steps: 2, inputTokens: 60, cacheReadTokens: 250, cacheWriteTokens: 20, tokensIn: 330, tokensOut: 17, costUsd: 0.002 });
  const noCost: Parameters<typeof readOpenCodeLine>[1] = {};
  readOpenCodeLine('{"type":"step_finish","part":{"tokens":{"input":10,"output":5}}}', noCost);
  assert.deepEqual(noCost, { steps: 1, inputTokens: 10, tokensIn: 10, tokensOut: 5 });
  const limited: Parameters<typeof readOpenCodeLine>[1] = {};
  for (const line of FREE_LIMIT) readOpenCodeLine(line, limited);
  assert.equal(limited.errorProblem, "agentLimit");
  const signedOut: Parameters<typeof readOpenCodeLine>[1] = {};
  readOpenCodeLine('{"type":"error","error":{"type":"provider.auth","message":"Invalid API key","status":401}}', signedOut);
  assert.equal(signedOut.errorProblem, "agentSignedOut");
  assert.equal(classifyOpenCode("Free usage limit reached"), "agentLimit");
  assert.equal(classifyOpenCode("boom"), "error");
});

test("a files-only folder: its file tools allowed, every path outside the folder and every other tool of its own refused", () => {
  const work = "/Users/ann/opensourcebook/.data/v1/work";
  const rules = (openCodeConfig({ ...base, cwd: work, workspace: { access: "files", connectorPort: 8650 } }, "/tmp/x/opensourcebook.md") as any).agents.opensourcebook.permissions;
  // The last rule that matches wins.
  assert.deepEqual(rules, [
    { action: "*", resource: "*", effect: "deny" },
    { action: "opensourcebook_*", resource: "*", effect: "allow" },
    { action: "read", resource: "*", effect: "allow" },
    { action: "edit", resource: "*", effect: "allow" },
    { action: "glob", resource: "*", effect: "allow" },
    { action: "grep", resource: "*", effect: "allow" },
    { action: "external_directory", resource: "*", effect: "deny" },
    { action: "external_directory", resource: work, effect: "allow" },
    { action: "external_directory", resource: `${work}/*`, effect: "allow" },
  ]);
  assert.ok(!rules.some((r: { action: string; effect: string }) => /shell|webfetch|websearch|subagent/.test(r.action) && r.effect === "allow"));
  assert.equal((openCodeConfig(base, "/tmp/x/opensourcebook.md") as any).agents.opensourcebook.permissions.length, 2, "no file tools without a folder");
  assert.equal(openCodeAdapter().filesOnly?.note, OPENCODE_FILES);
});

test("a files-only folder that holds a link leading out of it is refused at the start, as OpenCode follows links", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-oc-links-")));
  const work = join(root, "work");
  try {
    mkdirSync(join(work, "skills"), { recursive: true });
    writeFileSync(join(root, "outside.txt"), "x");
    writeFileSync(join(work, "skills", "a.md"), "x");
    symlinkSync(join(work, "skills", "a.md"), join(work, "inside-link"));
    assert.deepEqual(linksOut(work), [], "a link that stays inside is fine");
    symlinkSync(join(root, "outside.txt"), join(work, "skills", "out"));
    symlinkSync(join(root, "missing"), join(work, "dangling"));
    assert.deepEqual(linksOut(work).sort(), [join(work, "dangling"), join(work, "skills", "out")]);
    const end = await openCodeAdapter({ bin: "/nonexistent/opencode" }).run({ ...base, cwd: work, workspace: { access: "files", connectorPort: 8650 } }).done;
    assert.equal(end.ok, false);
    assert.match(end.detail!, /links that lead out/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("its own tools in a folder: each call goes to the log once it is made, Open Sourcebook's own never", () => {
  const heard: string[] = [];
  const seen: Parameters<typeof readOpenCodeLine>[1] = {};
  const hear = { onOwnTool: (what: string) => heard.push(what), server: "opensourcebook" };
  const call = (tool: string, input: Record<string, unknown>) => JSON.stringify({ type: "tool_use", sessionID: "ses_1", part: { type: "tool", tool, state: { status: "completed", input, output: "ok" } } });
  readOpenCodeLine(call("read", { path: "note.txt" }), seen, hear);
  readOpenCodeLine(call("grep", { pattern: "KIWI" }), seen, hear);
  readOpenCodeLine(call("opensourcebook_reply", { text: "pong" }), seen, hear);
  assert.deepEqual(heard, ["read note.txt", "grep KIWI"]);
  readOpenCodeLine(call("read", { path: "note.txt" }), seen);
});

test("pictures are attached to the message, and a kept session ends with its id and is gone on from by it", async () => {
  assert.deepEqual(openCodeArgs({ ...base, model: "opencode__big-pickle", session: { resume: "ses_abc" }, images: [{ path: "/t/image-1.png", mediaType: "image/png" }] }), ["run", "--standalone", "--format", "json", "--agent", "opensourcebook", "--archived", "--session", "ses_abc", "--file", "/t/image-1.png", "-m", "opencode/big-pickle"]);
  assert.ok(!openCodeArgs({ ...base, session: {} }).includes("--session"), "a first turn starts a new one");
  const adapter = openCodeAdapter({ bin: "/nonexistent/opencode" });
  assert.equal(adapter.images, true);
  assert.equal(adapter.sessions, true);
  const cli = fakeCli([{ args: "run --standalone", out: `${TURN.join("\n")}\n` }]);
  try {
    assert.equal((await openCodeAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir(), session: {} }).done).sessionId, "ses_1");
    assert.equal((await openCodeAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir() }).done).sessionId, undefined, "only when the turn keeps its session");
  } finally {
    cli.remove();
  }
});
