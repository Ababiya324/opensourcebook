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
import { classifyOpenCode, fileReference, freePort, FULL_ACTIONS, linksOut, lockedCommand, modelName, OPENCODE_EFFORTS, OPENCODE_FILES, OPENCODE_NOTE, OPENCODE_OWN, openCodeAdapter, openCodeArgs, openCodeBoxSpec, openCodeConfig, openCodeEnv, openCodePaths, readOpenCodeConnected, readOpenCodeLine, readOpenCodeModels, variantUnavailable } from "../src/agents/opencode.ts";
import { boxForPlatform, type Box, type BoxSpec } from "../src/box.ts";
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
  const config = openCodeConfig({ ...base, cwd: work, workspace: { access: "files", connectorPort: 8650 } }, "/tmp/x/opensourcebook.md", { XDG_DATA_HOME: "/Users/ann/.local/share" }) as any;
  const rules = config.agents.opensourcebook.permissions;
  const kept = join("/Users/ann/.local/share", "opencode", "tool-output");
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
    // Where it keeps a long tool answer whole, to read the rest of it, never to change.
    { action: "external_directory", resource: kept, effect: "allow" },
    { action: "external_directory", resource: `${kept}/*`, effect: "allow" },
    { action: "edit", resource: `${kept}/*`, effect: "deny" },
    { action: "edit", resource: `${work}/*`, effect: "allow" },
  ]);
  assert.equal(config.websearch, false);
  assert.ok(!rules.some((r: { action: string; effect: string }) => /shell|webfetch|websearch|subagent/.test(r.action) && r.effect === "allow"));
  assert.equal((openCodeConfig(base, "/tmp/x/opensourcebook.md") as any).agents.opensourcebook.permissions.length, 2, "no file tools without a folder");
  assert.equal(openCodeAdapter().filesOnly?.note, OPENCODE_FILES);
});

/** A box that runs the program as it is and keeps what it was asked to hold. */
function openBox(): Box & { specs: BoxSpec[] } {
  const specs: BoxSpec[] = [];
  return { kind: "seatbelt", specs, wrap: (bin, args, spec) => (specs.push(spec), { bin, args }) };
}

test("its shell, files and web only where a sandbox holds all of OpenCode: offered with one, files only without, and never started without", async () => {
  assert.equal(openCodeAdapter({ box: openBox() }).ownLock?.note, OPENCODE_OWN);
  assert.equal(openCodeAdapter({ box: null }).ownLock, undefined);
  assert.equal(!!openCodeAdapter().ownLock, !!boxForPlatform(), "this computer's own sandbox by default");
  const end = await openCodeAdapter({ bin: "/nonexistent/opencode", box: null }).run({ ...base, cwd: tmpdir(), workspace: { access: "full", own: true, connectorPort: 8650 } }).done;
  assert.equal(end.ok, false);
  assert.match(end.detail!, /sandbox/);
  // Nor inside the connector's box for an API key, which is not this adapter's way.
  assert.equal((await openCodeAdapter({ bin: "/nonexistent/opencode", box: openBox() }).run({ ...base, cwd: tmpdir(), workspace: { access: "full", connectorPort: 8650 } }).done).ok, false);
});

test("a full folder's rules: its files, shell and web allowed, sub-agents not, and no path outside the folder but what is named beside it, its temporary folder and its long answers", () => {
  const job = "/Users/ann/opensourcebook/.data/v1";
  const work = `${job}/work`;
  const reach = { write: [work], folders: [`${job}/sources`], files: [`${job}/README.md`, "/Users/ann/Papers/a.pdf"] };
  const config = openCodeConfig({ ...base, cwd: work, workspace: { access: "full", own: true, connectorPort: 8650, reach } }, "/tmp/x/opensourcebook.md", { XDG_DATA_HOME: "/Users/ann/.local/share" }, "/private/tmp/t1") as any;
  const rules: Array<{ action: string; resource: string; effect: string }> = config.agents.opensourcebook.permissions;
  assert.deepEqual(FULL_ACTIONS, ["read", "edit", "glob", "grep", "shell", "webfetch", "websearch"]);
  for (const action of FULL_ACTIONS) assert.ok(rules.some((r) => r.action === action && r.resource === "*" && r.effect === "allow"), action);
  assert.ok(!rules.some((r) => /subagent|skill|question/.test(r.action)), "refused by the first rule");
  assert.ok(!("websearch" in config), "its web search is left on");
  // The last rule that matches wins: every path outside refused, then these opened.
  const outside = rules.filter((r) => r.action === "external_directory");
  assert.deepEqual(outside[0], { action: "external_directory", resource: "*", effect: "deny" });
  const kept = join("/Users/ann/.local/share", "opencode", "tool-output");
  // A single file can't be named to its rules, so the folder that holds it is, and the sandbox opens the file alone.
  const opened = [work, kept, "/private/tmp/t1", `${job}/sources`, job, "/Users/ann/Papers"];
  assert.deepEqual(outside.slice(1).map((r) => r.resource), opened.flatMap((path) => [path, `${path}/*`]));
  assert.ok(outside.slice(1).every((r) => r.effect === "allow"));
  // Nothing beside the folder is edited, the folder itself is, though it sits inside one of them.
  const edits = rules.filter((r) => r.action === "edit").slice(1);
  assert.deepEqual(edits.slice(0, -1), [kept, `${job}/sources`, job, "/Users/ann/Papers"].map((folder) => ({ action: "edit", resource: `${folder}/*`, effect: "deny" })));
  assert.deepEqual(edits.at(-1), { action: "edit", resource: `${work}/*`, effect: "allow" });
});

test("the sandbox around a full folder: writes in the folder, its temporary folder and OpenCode's own files, reads of its settings and what is named beside it, one more port", () => {
  const home = "/Users/ann";
  assert.deepEqual(openCodePaths({}, home), { config: join(home, ".config", "opencode"), data: join(home, ".local", "share", "opencode"), cache: join(home, ".cache", "opencode"), state: join(home, ".local", "state", "opencode"), toolOutput: join(home, ".local", "share", "opencode", "tool-output") });
  // A key's turns keep OpenCode's files in a folder of Open Sourcebook's own.
  assert.equal(openCodePaths({ XDG_DATA_HOME: "/k/home/data", XDG_CONFIG_HOME: "/k/home/config" }, home).toolOutput, join("/k/home/data", "opencode", "tool-output"));
  assert.equal(openCodePaths({ XDG_CONFIG_HOME: "/k/home/config" }, home).config, join("/k/home/config", "opencode"));
  const work = `${home}/opensourcebook/.data/v1/work`;
  const reach = { write: [work], folders: [`${home}/opensourcebook/.data/v1/sources`], files: [`${home}/Papers/a.pdf`] };
  const spec = openCodeBoxSpec("/opt/homebrew/bin/opencode", { ...base, cwd: work, images: [{ path: "/private/var/folders/x/image-1.png", mediaType: "image/png" }], workspace: { access: "full", own: true, connectorPort: 8650, reach } }, "/private/tmp/t1", { PATH: "/usr/bin" }, home, ["/k/opencode"]);
  assert.equal(spec.workspace, work);
  assert.equal(spec.tmp, "/private/tmp/t1");
  assert.equal(spec.connectorPort, 8650);
  assert.deepEqual(spec.write, [join(home, ".local", "share", "opencode"), join(home, ".cache", "opencode"), join(home, ".local", "state", "opencode")]);
  for (const path of [join(home, ".config", "opencode"), ...reach.folders, ...reach.files, "/private/var/folders/x/image-1.png", "/k/opencode"]) assert.ok(spec.read.includes(path), path);
  assert.equal(spec.own, undefined, "the keychains stay shut");
  assert.ok(![...spec.read, ...spec.write].some((path) => path === home || path === join(home, ".config") || path === join(home, ".local")), "never the home folder or a whole settings folder");
  // The box's own rules, then the one port of OpenCode's own server for the turn.
  const box: Box = { kind: "seatbelt", wrap: (bin, args) => ({ bin: "/usr/bin/sandbox-exec", args: ["-p", "(version 1)", bin, ...args] }) };
  const command = lockedCommand(box, "opencode", ["serve"], spec, 50123);
  assert.deepEqual([command.bin, command.args[0], ...command.args.slice(2)], ["/usr/bin/sandbox-exec", "-p", "opencode", "serve"]);
  assert.match(command.args[1]!, /^\(version 1\)\n/);
  assert.match(command.args[1]!, /\(allow network-outbound \(remote ip "localhost:50123"\)\)$/);
  assert.ok(!/localhost:\*/.test(command.args[1]!), "never every port of this computer");
});

test("a turn in a full folder: a server of the turn's own with a password, then the turn against it, both in the box, the turn's folder named for both", { skip: process.platform === "win32" && "a shell script stands in for OpenCode" }, async () => {
  const cli = fakeCli([{ args: "serve", out: "server listening on http://127.0.0.1:1\n" }, { args: "run --server", out: `${TURN.join("\n")}\n` }]);
  const work = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-oc-full-")));
  const box = openBox();
  try {
    assert.equal(typeof (await freePort()), "number");
    const end = await openCodeAdapter({ bin: cli.bin, box }).run({ ...base, cwd: work, model: "opencode__big-pickle", workspace: { access: "full", own: true, connectorPort: 8650 } }).done;
    assert.equal(end.ok, true, end.detail);
    assert.equal(end.text, "Done.");
    const [serve, run] = cli.calls();
    const port = /^serve --hostname 127\.0\.0\.1 --port (\d+)$/.exec(serve!)?.[1];
    assert.ok(port, serve);
    assert.equal(run, `run --server http://127.0.0.1:${port} --format json --agent opensourcebook --archived -m opencode/big-pickle`);
    assert.ok(!run!.includes("--standalone"));
    assert.equal(box.specs.length, 2, "the server and the turn, both in the box");
    assert.ok(box.specs.every((spec) => spec.workspace === work && spec.tmp && spec.connectorPort === 8650));
    const env = cli.env();
    const value = (key: string) => env.find((line) => line.startsWith(`${key}=`))?.slice(key.length + 1);
    assert.match(value("OPENCODE_PASSWORD")!, /^[0-9a-f]{64}$/);
    assert.equal(value("PWD"), work);
    assert.equal(value("TMPDIR"), `${box.specs[0]!.tmp}/`);
    assert.equal(value("TMPPREFIX"), `${box.specs[0]!.tmp}/zsh`, "zsh keeps a here-document there, not in /tmp");
    assert.deepEqual(cli.stdins().filter(Boolean), ["hi"]);
  } finally {
    cli.remove();
    rmSync(work, { recursive: true, force: true });
  }
});

test("a server that does not start in the sandbox ends the turn saying so", { skip: process.platform === "win32" && "a shell script stands in for OpenCode" }, async () => {
  const cli = fakeCli([{ args: "serve", out: "", code: 3 }]);
  try {
    const end = await openCodeAdapter({ bin: cli.bin, box: openBox() }).run({ ...base, cwd: tmpdir(), workspace: { access: "full", own: true, connectorPort: 8650 } }).done;
    assert.equal(end.ok, false);
    assert.match(end.detail!, /server did not start/);
    assert.deepEqual(cli.calls().filter((call) => call.startsWith("run")), []);
  } finally {
    cli.remove();
  }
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

// The shape `opencode auth list --format json` prints (2.4.1), with made-up ids and a stand-in for any secret it might hold.
const AUTH_LIST = JSON.stringify([
  { id: "opencode", name: "OpenCode", connections: [{ type: "credential", id: "cred_aaaaaaaaaaaaaaaaaaaaaaaaaa", label: "Personal", method: "oauth", token: "sk-secret-1", refresh: "rt-secret-2" }] },
  { id: "openai", name: "OpenAI", connections: [
    { type: "credential", id: "cred_bbbbbbbbbbbbbbbbbbbbbbbbbb", label: "Work", method: "oauth", active: false, key: "sk-secret-3" },
    { type: "credential", id: "cred_cccccccccccccccccccccccccc", label: "Home", method: "oauth", active: true },
  ] },
  { id: "anthropic", name: "Anthropic", connections: [{ type: "credential", id: "cred_dddddddddddddddddddddddddd", method: "api" }] },
]);

test("which accounts it has connected: by label per sign-in, `active` only when it says so, nothing else of a connection", () => {
  const connected = readOpenCodeConnected(AUTH_LIST);
  assert.deepEqual(connected, [
    { way: "opencode", accounts: [{ label: "Personal" }] },
    { way: "chatgpt", accounts: [{ label: "Work", active: false }, { label: "Home", active: true }] },
    { way: "github-copilot", accounts: [] },
  ]);
  const said = JSON.stringify(connected);
  for (const secret of ["cred_", "sk-secret", "rt-secret", "oauth", "token", "refresh", "key"]) assert.ok(!said.includes(secret), `never ${secret}`);
  for (const way of connected!) for (const account of way.accounts) for (const field of Object.keys(account)) assert.ok(["label", "active"].includes(field), field);
  assert.deepEqual(readOpenCodeConnected("[]"), [
    { way: "opencode", accounts: [] },
    { way: "chatgpt", accounts: [] },
    { way: "github-copilot", accounts: [] },
  ]);
});

test("a list of a shape not expected, or not JSON, is not known", () => {
  for (const text of ["", "not json", "{}", '{"opencode":[]}', "[1]", '[{"id":"opencode"}]', '[{"connections":[]}]', '[{"id":"opencode","connections":"x"}]', '[{"id":"opencode","connections":[null]}]']) {
    assert.equal(readOpenCodeConnected(text), undefined, text);
  }
});

test("asks OpenCode's own list with a private server; a failed, missing or odd answer is not known, and never throws", async () => {
  const good = fakeCli([{ args: "auth list --format json --standalone", out: `${AUTH_LIST}\n` }]);
  const failed = fakeCli([{ args: "auth list", out: AUTH_LIST, code: 1 }]);
  const odd = fakeCli([{ args: "auth list", out: "Error: something\n" }]);
  try {
    const connected = await openCodeAdapter({ bin: good.bin }).connectedAccounts!();
    assert.deepEqual(connected?.find((w) => w.way === "opencode"), { way: "opencode", accounts: [{ label: "Personal" }] });
    assert.deepEqual(good.calls(), ["auth list --format json --standalone"]);
    assert.equal(await openCodeAdapter({ bin: failed.bin }).connectedAccounts!(), undefined);
    assert.equal(await openCodeAdapter({ bin: odd.bin }).connectedAccounts!(), undefined);
    assert.equal(await openCodeAdapter({ bin: join(tmpdir(), "no-such-opencode-here") }).connectedAccounts!(), undefined);
  } finally {
    good.remove();
    failed.remove();
    odd.remove();
  }
});
