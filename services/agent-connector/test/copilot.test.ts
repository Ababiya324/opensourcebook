/**
 * GitHub Copilot's CLI: its command line, the MCP config and agent it gets for a turn, what it says about itself, how a
 * turn runs and ends, and reading its JSON events. The events below are in the shape its published event schema
 * (`schemas/session-events.schema.json` in @github/copilot 1.0.114) and its JSON writer give them, read from the
 * package. The own-tool event, the usage file and the model list below are as a real, signed-in Copilot CLI 1.0.121
 * gave them in December 2026.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { classifyCopilot, COPILOT_FILE_TOOLS, COPILOT_FILES, COPILOT_LOCKED_OFF, COPILOT_MODELS, COPILOT_NOTE, COPILOT_OWN, COPILOT_OWN_TOOLS, copilotAdapter, copilotAgent, copilotArgs, copilotEnv, copilotLockHome, copilotLocks, copilotLockSettings, copilotMcpConfig, copilotReach, copilotSignIn, readCopilotLine, readCopilotModels, readUsage } from "../src/agents/copilot.ts";
import { fakeCli, nodeProgram } from "./fake-cli.ts";

const base = { turnId: "t1", systemPrompt: "You are Open Sourcebook's chat.", prompt: "hi", cwd: "/tmp/opensourcebook-agent-x", mcp: { name: "opensourcebook", url: "http://127.0.0.1:8650/mcp/t1", headers: { Authorization: "Bearer s3cret" } } };
const files = { mcp: "/tmp/c/mcp.json", agentRoot: "/tmp/c/agent", agent: "opensourcebook-turn-abc", usage: "/tmp/c/usage.json" };

const at = "2026-11-20T14:00:00.000Z";
let n = 0;
const ev = (type: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}) => JSON.stringify({ id: `e${++n}`, timestamp: at, parentId: null, type, data, ...extra });
const TURN = [
  ev("session.start", { sessionId: "s1", version: 1, producer: "copilot-agent", copilotVersion: "1.0.114", startTime: at, selectedModel: "claude-haiku-5.5" }),
  ev("user.message", { content: "hi" }),
  ev("assistant.message", { messageId: "m1", content: "Let me answer.", model: "claude-haiku-5.5", toolRequests: [{ toolCallId: "c1", name: "opensourcebook-reply", arguments: { text: "pong" } }] }),
  ev("tool.execution_start", { toolCallId: "c1", toolName: "opensourcebook-reply", mcpServerName: "opensourcebook", mcpToolName: "reply" }),
  ev("tool.execution_complete", { toolCallId: "c1", success: true }),
  ev("assistant.message", { messageId: "m2", content: "Thinking it over.", model: "claude-haiku-5.5" }, { agentId: "sub-1" }),
  ev("assistant.message", { messageId: "m3", content: "Done.", model: "claude-haiku-5.5", toolRequests: [] }),
  JSON.stringify({ type: "result", timestamp: at, sessionId: "s1", exitCode: 0, usage: { premiumRequests: 1, totalApiDurationMs: 900, sessionDurationMs: 1200, codeChanges: { linesAdded: 0, linesRemoved: 0, filesModified: [] } } }),
];

const QUOTA = [
  ev("session.start", { sessionId: "s2", version: 1, producer: "copilot-agent", copilotVersion: "1.0.114", startTime: at }),
  ev("session.error", { errorType: "quota", message: "You have used all of your premium requests for this month. Your plan resets on December 1." , statusCode: 402 }),
  JSON.stringify({ type: "result", timestamp: at, sessionId: "s2", exitCode: 1, usage: {} }),
];

test("its command line: JSON events, its own tools off the list and refused by kind, Open Sourcebook's server added and allowed, nothing of the person's read", () => {
  const args = copilotArgs({ ...base, model: "claude-haiku-5.5", effort: "low" }, files);
  for (const flag of ["--no-auto-update", "--no-custom-instructions", "--no-ask-user", "--disable-builtin-mcps", "--disallow-temp-dir", "--sync-session=off"]) assert.ok(args.includes(flag), flag);
  assert.deepEqual(args.slice(0, 2), ["--output-format", "json"]);
  assert.equal(args[args.indexOf("--additional-mcp-config") + 1], "@/tmp/c/mcp.json", "the server's token in a file, not on the command line");
  assert.equal(args[args.indexOf("--add-dir") + 1], "/tmp/c/agent");
  assert.equal(args[args.indexOf("--agent") + 1], "opensourcebook-turn-abc");
  assert.deepEqual(args[args.indexOf("--excluded-tools") + 1]!.split(","), COPILOT_OWN_TOOLS);
  assert.equal(args[args.indexOf("--allow-tool") + 1], "opensourcebook");
  assert.deepEqual(args.flatMap((a, i) => (a === "--deny-tool" ? [args[i + 1]] : [])), ["shell", "url", "memory", "read", "write"]);
  assert.equal(args[args.indexOf("--usage-output-file") + 1], "/tmp/c/usage.json");
  assert.deepEqual(args.slice(-4), ["--model", "claude-haiku-5.5", "--reasoning-effort", "low"]);
  assert.ok(!copilotArgs(base, files).includes("--model"), "its own default model");
  assert.ok(!args.includes(base.prompt), "the prompt is piped on stdin");
  assert.ok(!args.some((a) => /^(--allow-all|--yolo|--allow-all-tools|--allow-all-paths|--trust-folder|--autopilot|--enable-memory)$/.test(a)), "nothing approved or trusted wholesale");
  assert.ok(!args.join(" ").includes("s3cret"));
});

test("its MCP config for a turn: Open Sourcebook's server over HTTP with its headers, every tool of it, and minutes to answer", () => {
  assert.deepEqual(copilotMcpConfig(base), { mcpServers: { opensourcebook: { type: "http", url: base.mcp.url, headers: base.mcp.headers, tools: ["*"], timeout: 900_000 } } });
});

test("its agent for a turn: Open Sourcebook's system prompt, never picked on its own", () => {
  const agent = copilotAgent(base);
  assert.match(agent, /^---\nname: Open Sourcebook\ndescription: .+\ninfer: false\n---\nYou are Open Sourcebook's chat\.\n$/);
});

test("its environment: no update, no plugins found on their own, never Open Sourcebook's own settings, nothing that widens the run", () => {
  const env = copilotEnv({ PATH: "/usr/bin", OPENSOURCEBOOK_CONNECTOR_TOKEN: "x", OPENSOURCEBOOK_ANTHROPIC_API_KEY: "k", COPILOT_ALLOW_ALL: "true", COPILOT_CUSTOM_INSTRUCTIONS_DIRS: "/x", COPILOT_SKILLS_DIRS: "/y", COPILOT_PLAN_THEN_AUTOPILOT: "1", COPILOT_ASSISTED_APPROVAL: "true", GH_TOKEN: "theirs" });
  assert.equal(env.COPILOT_AUTO_UPDATE, "false");
  assert.equal(env.COPILOT_PLUGIN_DIR_ONLY, "true");
  for (const key of ["OPENSOURCEBOOK_CONNECTOR_TOKEN", "OPENSOURCEBOOK_ANTHROPIC_API_KEY", "COPILOT_ALLOW_ALL", "COPILOT_CUSTOM_INSTRUCTIONS_DIRS", "COPILOT_SKILLS_DIRS", "COPILOT_PLAN_THEN_AUTOPILOT", "COPILOT_ASSISTED_APPROVAL"]) assert.equal(env[key], undefined, key);
  assert.equal(env.GH_TOKEN, "theirs", "how it signs in is its own business, as in any shell of theirs");
  assert.equal(env.PATH, "/usr/bin");
});

test("what it says about itself: not installed, or ready with how it answers; its models, efforts and defaults; it has no box", async () => {
  const adapter = copilotAdapter({ bin: "/nonexistent/copilot" });
  assert.deepEqual(await adapter.info(), { installed: false });
  assert.equal(adapter.boxing, undefined, "work that asks for everything gets files only");
  assert.equal(adapter.filesOnly?.note, COPILOT_FILES);
  assert.equal(adapter.signIn, "/nonexistent/copilot login");
  assert.ok(adapter.models!.some((m) => m.id === "auto"));
  for (const model of Object.values(adapter.defaultModels!)) assert.ok(adapter.models!.some((m) => m.id === model), model);
  assert.deepEqual(adapter.efforts?.map((e) => e.id), ["low", "medium", "high", "xhigh"]);
  assert.equal(adapter.signInNeeded, true, "it answers only once signed in");
  const cli = fakeCli([{ args: "--version", out: "GitHub Copilot CLI 1.0.114.\nRun 'copilot update' to check for updates.\n" }]);
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-copilot-home-"));
  try {
    assert.deepEqual(await copilotAdapter({ bin: cli.bin, home, env: {}, gh: join(home, "no-gh") }).info(), { installed: true, version: "1.0.114", signedIn: false, note: COPILOT_NOTE }, "no token, no account listed, no GitHub CLI: signed out");
    assert.deepEqual(cli.calls(), ["--version", "help config"], "asked for its models; its sign-in is looked for, never asked of it");
  } finally {
    cli.remove();
    rmSync(home, { recursive: true, force: true });
  }
});

test("a turn: the prompt piped on stdin, the turn's files written and removed, the main agent's last words", async () => {
  const cli = fakeCli([{ args: "--output-format json", out: `${TURN.join("\n")}\n` }]);
  try {
    const end = await copilotAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir() }).done;
    assert.deepEqual(end, { ok: true, text: "Done.", model: "claude-haiku-5.5" });
    assert.deepEqual(cli.stdins(), ["hi"]);
    const args = cli.calls()[0]!.split(" ");
    const mcp = args[args.indexOf("--additional-mcp-config") + 1]!.slice(1);
    assert.match(mcp, /opensourcebook-copilot-.*mcp\.json$/);
    assert.throws(() => readFileSync(mcp), "removed when the turn ends");
    assert.match(args[args.indexOf("--agent") + 1]!, /^opensourcebook-turn-[0-9a-f]{12}$/);
    const env = cli.env();
    assert.ok(env.includes("COPILOT_PLUGIN_DIR_ONLY=true"));
  } finally {
    cli.remove();
  }
});

test("its usage file: tokens summed over its models, and the model when there was one", () => {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-copilot-usage-"));
  try {
    const path = join(dir, "usage.json");
    writeFileSync(path, JSON.stringify({ totalNanoAiu: 1, totalPremiumRequestCost: 1, modelMetrics: { "claude-haiku-5.5": { requests: { count: 2, cost: 1 }, usage: { inputTokens: 200, outputTokens: 10, cacheReadTokens: 40, cacheWriteTokens: 10 } } } }));
    // Its input count holds the cached tokens too: 200 in all, 150 of them new.
    assert.deepEqual(readUsage(path), { model: "claude-haiku-5.5", tokensIn: 200, inputTokens: 150, tokensOut: 10, cacheReadTokens: 40, cacheWriteTokens: 10 });
    writeFileSync(path, JSON.stringify({ modelMetrics: { a: { usage: { inputTokens: 1, outputTokens: 1 } }, b: { usage: { inputTokens: 2, outputTokens: 3 } } } }));
    assert.deepEqual(readUsage(path), { tokensIn: 3, inputTokens: 3, tokensOut: 4 });
    assert.deepEqual(readUsage(join(dir, "none.json")), {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a turn's end: out of its plan's requests, signed out, missing, or another error in its own words", async () => {
  const limited = fakeCli([{ args: "--output-format", out: `${QUOTA.join("\n")}\n`, code: 1 }]);
  try {
    const refused = await copilotAdapter({ bin: limited.bin }).run({ ...base, cwd: tmpdir() }).done;
    assert.equal(refused.ok, false);
    assert.equal(refused.problem, "agentLimit");
    assert.equal(refused.said, "You have used all of your premium requests for this month. Your plan resets on December 1.");
    assert.equal((await copilotAdapter({ bin: "/nonexistent/copilot" }).run({ ...base, cwd: tmpdir() }).done).problem, "agentMissing");
  } finally {
    limited.remove();
  }
  assert.equal(classifyCopilot("authentication", ""), "agentSignedOut");
  assert.equal(classifyCopilot("rate_limit", ""), "agentLimit");
  assert.equal(classifyCopilot(undefined, "Error: No authentication information found."), "agentSignedOut");
  assert.equal(classifyCopilot(undefined, "boom"), "error");
});

test("its JSON events: only the main agent's words since its last tool call, the model, a result's exit code and an error's words", () => {
  const seen: Parameters<typeof readCopilotLine>[1] = {};
  for (const line of ["Loading…", ...TURN]) readCopilotLine(line, seen);
  assert.deepEqual(seen, { model: "claude-haiku-5.5", sessionId: "s1", text: "Done.", exitCode: 0 });
  const failed: Parameters<typeof readCopilotLine>[1] = {};
  for (const line of QUOTA) readCopilotLine(line, failed);
  assert.equal(failed.errorType, "quota");
  assert.equal(failed.exitCode, 1);
});

test("a files-only folder: its file tools back on the list and reads and writes allowed, its shell, the web and the rest still off", () => {
  const spec = { ...base, cwd: "/Users/ann/opensourcebook/.data/v1/work", workspace: { access: "files" as const, connectorPort: 8650 } };
  const args = copilotArgs(spec, files);
  const excluded = args[args.indexOf("--excluded-tools") + 1]!.split(",");
  for (const tool of COPILOT_FILE_TOOLS) assert.ok(!excluded.includes(tool), tool);
  for (const tool of ["bash", "powershell", "web_fetch", "web_search", "task", "skill"]) assert.ok(excluded.includes(tool), tool);
  assert.deepEqual(args.flatMap((a, i) => (a === "--allow-tool" ? [args[i + 1]] : [])), ["opensourcebook", "read,write"]);
  assert.deepEqual(args.flatMap((a, i) => (a === "--deny-tool" ? [args[i + 1]] : [])), ["shell", "url", "memory"]);
  assert.ok(args.includes("--disallow-temp-dir"));
  assert.ok(!args.includes("--allow-all-paths"));
});

test("a files-only folder holding a link out of it is refused at the start", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-copilot-folder-")));
  const work = join(root, "work");
  try {
    mkdirSync(join(work, "skills"), { recursive: true });
    writeFileSync(join(root, "outside.txt"), "x");
    symlinkSync(join(root, "outside.txt"), join(work, "out"));
    const end = await copilotAdapter({ bin: "/nonexistent/copilot" }).run({ ...base, cwd: work, workspace: { access: "files", connectorPort: 8650 } }).done;
    assert.equal(end.ok, false);
    assert.match(end.detail!, /links that lead out/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("copilotAdapter tags its model tiers, effort weights, and high work effort", () => {
  const adapter = copilotAdapter();
  assert.deepEqual(adapter.defaultModels, { chat: "claude-haiku-5.5", work: "claude-sonnet-5.5" });
  assert.deepEqual(adapter.defaultEfforts, { work: "high" });
  assert.deepEqual(
    adapter.models!.map((m) => [m.id, m.tier]),
    [
      ["auto", undefined],
      ["claude-haiku-5.5", "fast"],
      ["claude-sonnet-5.5", "balanced"],
      ["claude-opus-5.5", "strong"],
      ["gpt-6.1-sol", "balanced"],
      ["gemini-3.8-flash", "fast"],
    ],
  );
  assert.deepEqual(
    adapter.efforts!.map((e) => [e.id, e.weight]),
    [["low", "light"], ["medium", "medium"], ["high", "high"], ["xhigh", "max"]],
  );
});

test("its effort: the flag its help names, and none with its routing model, which takes none", () => {
  const withEffort = copilotArgs({ ...base, model: "claude-sonnet-5.5", effort: "high" }, files);
  assert.deepEqual(withEffort.slice(-4), ["--model", "claude-sonnet-5.5", "--reasoning-effort", "high"]);
  assert.ok(!withEffort.includes("--effort"));
  const auto = copilotArgs({ ...base, model: "auto", effort: "high" }, files);
  assert.ok(!auto.includes("--reasoning-effort"), "auto refuses a turn that names an effort");
  assert.deepEqual(auto.slice(-2), ["--model", "auto"]);
});

test("its models: the ids its config help lists, auto first, with the names and tiers known here", async () => {
  const help = ["Configuration Settings:", "", "  `stayInAutopilot`: whether to stay.", "    - When `true` (default), it stays", "", "  `model`: AI model to use for Copilot CLI; can be changed with /model.", '    - "claude-sonnet-5.5"', '    - "mai-code-2-flash"', '    - "claude-haiku-5.5"', "", "  `contextTier`: context window tier.", '    - "default"'];
  assert.deepEqual(readCopilotModels(help), [
    { id: "auto", label: "Auto" },
    { id: "claude-sonnet-5.5", label: "Claude Sonnet 5.5", tier: "balanced" },
    { id: "mai-code-2-flash", label: "mai-code-2-flash" },
    { id: "claude-haiku-5.5", label: "Claude Haiku 5.5", tier: "fast" },
  ]);
  assert.deepEqual(readCopilotModels(["no settings here"]), []);
  const cli = fakeCli([{ args: "--version", out: "GitHub Copilot CLI 1.0.121.\n" }, { args: "help config", out: `${help.join("\n")}\n` }]);
  try {
    const info = await copilotAdapter({ bin: cli.bin, env: { GH_TOKEN: "t" } }).info();
    assert.deepEqual(info.models!.map((m) => m.id), ["auto", "claude-sonnet-5.5", "mai-code-2-flash", "claude-haiku-5.5"]);
  } finally {
    cli.remove();
  }
  assert.equal(copilotAdapter().models, COPILOT_MODELS, "a few named here until its own list is read");
});

test("its own tools in a folder: each call goes to the log as it starts, Open Sourcebook's own never", () => {
  const heard: string[] = [];
  const seen: Parameters<typeof readCopilotLine>[1] = {};
  readCopilotLine(ev("tool.execution_start", { toolCallId: "c1", toolName: "view", toolTitle: "Viewing file", arguments: { path: "/work/skills/teaching/SKILL.md" }, model: "mai-code-2-flash" }), seen, (what) => heard.push(what));
  readCopilotLine(ev("tool.execution_start", { toolCallId: "c2", toolName: "rg", arguments: { pattern: "KIWI", paths: "." } }), seen, (what) => heard.push(what));
  readCopilotLine(ev("tool.execution_start", { toolCallId: "c3", toolName: "opensourcebook-reply", mcpServerName: "opensourcebook", mcpToolName: "reply" }), seen, (what) => heard.push(what));
  assert.deepEqual(heard, ["view /work/skills/teaching/SKILL.md", "rg KIWI"]);
  readCopilotLine(ev("tool.execution_start", { toolCallId: "c4", toolName: "view", arguments: { path: "/x" } }), seen);
});

test("pictures are attached to the prompt, and a kept session ends with its id and is gone on from by it", async () => {
  const args = copilotArgs({ ...base, images: [{ path: "/t/image-1.png", mediaType: "image/png" }, { path: "/t/image-2.jpg", mediaType: "image/jpeg" }], session: { resume: "568d4243-aaaa" } }, files);
  assert.ok(args.join(" ").includes("--attachment /t/image-1.png --attachment /t/image-2.jpg"));
  assert.ok(args.includes("--resume=568d4243-aaaa"));
  assert.ok(!copilotArgs(base, files).some((a) => a.startsWith("--resume") || a === "--attachment"), "neither unless the turn has them");
  const adapter = copilotAdapter({ bin: "/nonexistent/copilot" });
  assert.equal(adapter.images, true);
  assert.equal(adapter.sessions, true);
  const cli = fakeCli([{ args: "--output-format json", out: `${TURN.join("\n")}\n` }]);
  try {
    assert.equal((await copilotAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir(), session: {} }).done).sessionId, "s1");
    assert.equal((await copilotAdapter({ bin: cli.bin }).run({ ...base, cwd: tmpdir() }).done).sessionId, undefined, "only when the turn keeps its session");
  } finally {
    cli.remove();
  }
});

const job = "/Users/ann/opensourcebook/.data/v1";
const reach = { write: [`${job}/work`], folders: [`${job}/sources`, `${job}/extracted`], files: [`${job}/README.md`, "/Users/ann/Documents/paper [draft].pdf"] };
const lockedSpec = { ...base, cwd: `${job}/work`, workspace: { access: "full" as const, own: true, connectorPort: 8650, reach } };
const lock = { home: "/tmp/c/home", tmp: "/tmp/c/tmp" };

test("its own sandbox is offered where its help says it runs: macOS, Linux and Windows; elsewhere its file tools only", () => {
  for (const platform of ["darwin", "linux", "win32"] as const) assert.equal(copilotAdapter({ platform, release: "1.0.0" }).ownLock?.note, COPILOT_OWN, platform);
  assert.equal(copilotLocks("freebsd", "14.0"), false);
  const other = copilotAdapter({ platform: "freebsd", release: "14.0" });
  assert.equal(other.ownLock, undefined);
  assert.equal(other.filesOnly?.note, COPILOT_FILES);
});

test("a turn held by its own sandbox: the sandbox on, every tool approved, its shell, files and web on the list, the rest off, nothing wider", () => {
  const args = copilotArgs(lockedSpec, { ...files, lock });
  assert.ok(args.includes("--sandbox"));
  assert.ok(args.includes("--allow-all-tools") && args.includes("--allow-all-urls"));
  for (const wider of ["--allow-all-paths", "--allow-all", "--yolo", "--trust-folder"]) assert.ok(!args.includes(wider), wider);
  assert.ok(args.includes("--disallow-temp-dir") && args.includes("--no-custom-instructions") && args.includes("--no-ask-user"));
  const excluded = args[args.indexOf("--excluded-tools") + 1]!.split(",");
  assert.deepEqual(excluded, COPILOT_LOCKED_OFF);
  for (const tool of [...COPILOT_FILE_TOOLS, "bash", "read_bash", "web_fetch", "web_search"]) assert.ok(!excluded.includes(tool), tool);
  for (const tool of ["task", "write_agent", "skill", "ask_user", "store_memory", "sql"]) assert.ok(excluded.includes(tool), tool);
  const denied = args.flatMap((a, i) => (a === "--deny-tool" ? [args[i + 1]!] : []));
  assert.ok(denied.includes("memory"));
  assert.ok(!denied.includes("shell") && !denied.includes("url") && !denied.includes("write"));
  // Without the turn's settings folder there is no sandbox to hold it, so nothing of its own is turned on.
  const bare = copilotArgs(lockedSpec, files);
  assert.ok(!bare.includes("--sandbox") && !bare.includes("--allow-all-tools"));
  assert.deepEqual(bare[bare.indexOf("--excluded-tools") + 1]!.split(","), COPILOT_OWN_TOOLS);
  // A full workspace that is not its own lock's (a box it does not have) gets nothing of its own either.
  const boxed = copilotArgs({ ...lockedSpec, workspace: { access: "full" as const, connectorPort: 8650 } }, { ...files, lock });
  assert.ok(!boxed.includes("--sandbox") && !boxed.includes("--allow-all-tools"));
});

test("what is beside a locked folder: added to its path check by folder, every one read only to its sandbox, and every write there refused by rule", () => {
  const beside = copilotReach(reach);
  assert.deepEqual(beside.dirs, [`${job}/sources`, `${job}/extracted`, job, "/Users/ann/Documents"]);
  for (const dir of beside.dirs) assert.ok(beside.readOnly.includes(dir), `${dir}: a folder added and not read only is writable by its shell`);
  for (const file of reach.files) assert.ok(beside.readOnly.includes(file), file);
  assert.deepEqual(beside.denied, [`write(${job}/sources/**)`, `write(${job}/extracted/**)`, `write(${job}/README.md)`, "write(/Users/ann/Documents/paper [[]draft].pdf)", "write(/Users/ann/Documents/**)"]);
  assert.ok(!beside.denied.includes(`write(${job}/**)`), "the folder that holds the work folder is held by the sandbox, as a rule would refuse the work folder too");
  assert.deepEqual(copilotReach(undefined), { dirs: [], readOnly: [], denied: [] });
  const args = copilotArgs(lockedSpec, { ...files, lock });
  const added = args.flatMap((a, i) => (a === "--add-dir" ? [args[i + 1]!] : []));
  assert.deepEqual(added, [files.agentRoot, lock.tmp, ...beside.dirs]);
  const denied = args.flatMap((a, i) => (a === "--deny-tool" ? [args[i + 1]!] : []));
  for (const rule of beside.denied) assert.ok(denied.includes(rule), rule);
});

test("the settings of a locked turn: writes to the folder only, the rest read only, no way out, no sign-in of the person's in its shell", () => {
  const { sandbox } = copilotLockSettings(reach, ["/tmp/c/agent"]) as { sandbox: Record<string, any> };
  assert.equal(sandbox.enabled, true);
  assert.equal(sandbox.allowBypass, false);
  assert.equal(sandbox.allowDevToolAccess, false);
  assert.deepEqual(sandbox.auth, { git: false, gh: false });
  assert.equal(sandbox.userPolicy.seatbelt.keychainAccess, false);
  assert.deepEqual(sandbox.userPolicy.filesystem.readwritePaths, [`${job}/work`]);
  assert.deepEqual(sandbox.userPolicy.filesystem.readonlyPaths, ["/tmp/c/agent", ...copilotReach(reach).readOnly]);
  assert.deepEqual(sandbox.userPolicy.network, { allowOutbound: true, allowLocalNetwork: true });
});

test("a locked turn's environment: its settings folder and temporary folder are the turn's own, never the person's", () => {
  const env = copilotEnv({ PATH: "/usr/bin", HOME: "/Users/ann", COPILOT_HOME: "/Users/ann/.copilot", TMPDIR: "/var/folders/x/T/" }, lock);
  assert.equal(env.COPILOT_HOME, lock.home);
  assert.equal(env.TMPDIR, lock.tmp);
  assert.equal(copilotEnv({ PATH: "/usr/bin", HOME: "/Users/ann" }).COPILOT_HOME, undefined, "any other turn runs as the person has it");
});

test("a locked turn for real files: its rules written in a settings folder of its own that goes with the turn, or stays for a kept session", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-copilot-lock-")));
  const work = join(root, "job", "work");
  const state = join(root, "state");
  mkdirSync(work, { recursive: true });
  const spec = { ...base, cwd: work, workspace: { access: "full" as const, own: true, connectorPort: 8650, reach: { write: [work], folders: [], files: [join(root, "job", "README.md")] } } };
  const cli = fakeCli([{ args: "--output-format json", out: `${TURN.join("\n")}\n` }]);
  try {
    const adapter = copilotAdapter({ bin: cli.bin, stateDir: state, platform: "darwin", release: "25.0.0" });
    assert.equal((await adapter.run(spec).done).ok, true);
    const envOf = (name: string) => cli.env().find((line) => line.startsWith(`${name}=`))?.slice(name.length + 1);
    const home = envOf("COPILOT_HOME")!;
    const tmp = envOf("TMPDIR")!;
    assert.match(home, /opensourcebook-copilot-[^/\\]+[/\\]home$/);
    assert.match(tmp, /opensourcebook-copilot-[^/\\]+[/\\]tmp$/);
    assert.ok(!existsSync(home) && !existsSync(tmp), "gone with the turn");
    assert.ok(!existsSync(state), "nothing kept without a session");
    assert.ok(cli.calls()[0]!.includes(`--sandbox --allow-all-tools --allow-all-urls --add-dir ${tmp} --add-dir ${join(root, "job")}`));

    assert.equal((await adapter.run({ ...spec, session: { resume: "0cb916db-26aa" } }).done).sessionId, "s1");
    const kept = copilotLockHome(work, state);
    assert.equal(envOf("COPILOT_HOME"), kept);
    const settings = JSON.parse(readFileSync(join(kept, "settings.json"), "utf8")) as { sandbox: Record<string, any> };
    assert.equal(settings.sandbox.enabled, true);
    assert.ok(settings.sandbox.userPolicy.filesystem.readonlyPaths.includes(join(root, "job")));
    assert.ok(!cli.calls()[1]!.includes("--resume"), "a session that is not in its settings folder is not gone on from");
    mkdirSync(join(kept, "session-state", "0cb916db-26aa"), { recursive: true });
    await adapter.run({ ...spec, session: { resume: "0cb916db-26aa" } }).done;
    assert.ok(cli.calls()[2]!.includes("--resume=0cb916db-26aa"));
    assert.notEqual(copilotLockHome(work, state), copilotLockHome(join(root, "job"), state), "one for each work folder");
  } finally {
    cli.remove();
    rmSync(root, { recursive: true, force: true });
  }
});

/** A stand-in for GitHub CLI in `dir`: it records its arguments, says `said` on stderr and exits with `code`. */
function fakeGh(dir: string, code: number, said = ""): { bin: string; calls: () => string[] } {
  const log = join(dir, "gh-calls");
  const bin = nodeProgram(dir, "gh", `require("node:fs").appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(" ") + "\\n");\nprocess.stderr.write(${JSON.stringify(said)});\nprocess.exitCode = ${code};\n`);
  return { bin, calls: () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : []) };
}

test("whether it is signed in: a token in its environment, an account it lists, or GitHub CLI's own word, only by presence", async () => {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-copilot-signin-"));
  const own = join(home, ".copilot");
  mkdirSync(own);
  try {
    const signedInGh = fakeGh(home, 0);
    const outGh = fakeGh(mkdtempSync(join(home, "out-")), 1, "You are not logged into any accounts on github.com\n");
    const oddGh = fakeGh(mkdtempSync(join(home, "odd-")), 1, "X Failed to log in to github.com: the token is invalid\n");
    const missing = join(home, "no-gh");
    assert.deepEqual(await copilotSignIn({ GH_TOKEN: "t" }, home, signedInGh.bin), { signedIn: true }, "a token in its environment");
    assert.deepEqual(signedInGh.calls(), [], "GitHub CLI not asked when a token is there");
    assert.deepEqual(await copilotSignIn({ COPILOT_PROVIDER_BASE_URL: "http://127.0.0.1:1/v1" }, home, missing), { apiKey: true }, "its own model provider, no GitHub");
    assert.deepEqual(await copilotSignIn({}, home, missing), { signedIn: false }, "nothing, and no GitHub CLI");
    assert.deepEqual(await copilotSignIn({}, home, outGh.bin), { signedIn: false }, "GitHub CLI says it is not signed in");
    assert.deepEqual(outGh.calls(), ["auth status --hostname github.com"]);
    assert.deepEqual(await copilotSignIn({}, home, signedInGh.bin), { signedIn: true }, "GitHub CLI says it is signed in");
    assert.deepEqual(await copilotSignIn({}, home, oddGh.bin), {}, "GitHub CLI says neither: not known");
    await copilotSignIn({ COPILOT_GH_HOST: "https://example.ghe.com/" }, home, outGh.bin);
    assert.equal(outGh.calls().at(-1), "auth status --hostname example.ghe.com", "the host it signs in to");
    writeFileSync(join(own, "config.json"), `// its own comments\n${JSON.stringify({ firstLaunchAt: "x", loggedInUsers: [{ host: "https://github.com", login: "someone" }], copilotTokens: { "https://github.com:someone": "gho_SECRET" } })}`);
    const listed = await copilotSignIn({}, home, missing);
    assert.deepEqual(listed, { signedIn: true }, "an account it lists as signed in");
    assert.ok(!JSON.stringify(listed).includes("gho_SECRET") && !JSON.stringify(listed).includes("someone"), "nothing of the account");
    writeFileSync(join(own, "config.json"), JSON.stringify({ firstLaunchAt: "x", loggedInUsers: [] }));
    assert.deepEqual(await copilotSignIn({}, home, outGh.bin), { signedIn: false }, "an empty list");
    writeFileSync(join(own, "config.json"), "{ nope");
    assert.deepEqual(await copilotSignIn({}, home, outGh.bin), {}, "a config it could not read: only a yes is an answer");
    assert.deepEqual(await copilotSignIn({ COPILOT_HOME: join(home, "elsewhere") }, home, missing), { signedIn: false }, "its folder where COPILOT_HOME says");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
