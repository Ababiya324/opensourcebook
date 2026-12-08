/**
 * Google's Gemini CLI: its command line, the policy, settings and environment a turn gets, what it says about itself,
 * how a turn runs and ends, and reading its stream-json events. The events are in the shape Gemini CLI 0.72.0 wrote them
 * in a turn against a stand-in model.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { classifyGemini, foundOn, geminiSignIn, osbScript, toolkitOpens, withOwnPath, GEMINI_FOLDER_NOTE, GEMINI_NOTE, GEMINI_OWN, geminiAdapter, geminiArgs, geminiEnv, geminiOwnPath, geminiPolicy, geminiSettings, OWN_TOOLS, pathOpens, readGeminiLine, SHELL_TOOL, writeShellLinks } from "../src/agents/gemini.ts";
import { installForPlatform } from "../src/agents/types.ts";
import { realPath } from "../src/box.ts";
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
  const adapter = geminiAdapter({ bin: "/nonexistent/gemini", platform: "linux" });
  assert.deepEqual(await adapter.info(), { installed: false });
  assert.equal(adapter.signIn, "/nonexistent/gemini");
  assert.equal(adapter.signInCommand, undefined, "its own sign-in command asks in a terminal");
  assert.deepEqual(adapter.signInAcp!(), { bin: "/nonexistent/gemini", args: ["--acp"], methodId: "oauth-personal" }, "its Google sign-in through its own protocol program");
  assert.equal(adapter.maker, "google");
  assert.deepEqual(adapter.models!.map((m) => [m.id, m.tier]), [["auto", undefined], ["flash-lite", "fast"], ["flash", "balanced"], ["pro", "strong"]]);
  assert.deepEqual(adapter.defaultModels, { chat: "flash", work: "pro" });
  assert.deepEqual(adapter.efforts!.map((e) => [e.id, e.weight]), [["low", "light"], ["high", "high"]]);
  assert.equal(adapter.defaultEfforts, undefined, "none passed unless picked");
  assert.equal(installForPlatform(adapter.install!, "win32").command, "npm install -g @google/gemini-cli");
  assert.equal(installForPlatform(adapter.install!, "darwin").command, "npm install -g @google/gemini-cli");
  assert.equal(adapter.signInNeeded, true, "it answers only once signed in or on a key");
  const cli = fakeCli([{ args: "--version", out: "0.72.0\n" }]);
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-gemini-home-"));
  try {
    assert.deepEqual(await geminiAdapter({ bin: cli.bin, platform: "linux", home, env: {} }).info(), { installed: true, version: "0.72.0", signedIn: false, note: GEMINI_NOTE }, "no way of signing in set up: signed out");
    assert.deepEqual(cli.calls(), ["--version"], "its sign-in is looked for, never asked of it");
  } finally {
    cli.remove();
    rmSync(home, { recursive: true, force: true });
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

const ownWorkspace = (work: string, sources: string) => ({ access: "full" as const, own: true, connectorPort: 0, reach: { write: [work], folders: [sources], files: [] } });

test("its policy in a workspace: its file and web tools and its shell allowed by name, its shell with redirection; nothing else of its own", () => {
  const policy = geminiPolicy("opensourcebook", true);
  const rules = policy.split("[[rule]]").slice(1);
  assert.equal(rules.length, 4);
  assert.match(rules[0]!, /toolName = "\*"\ndecision = "deny"\npriority = 100/, "every other tool still refused");
  assert.match(rules[2]!, new RegExp(`toolName = \\[${OWN_TOOLS.map((t) => `"${t}"`).join(", ").replace(/[[\]]/g, "\\$&")}\\]\ndecision = "allow"`));
  assert.match(rules[3]!, new RegExp(`toolName = "${SHELL_TOOL}"\ndecision = "allow"\npriority = 200\nallowRedirection = true\nallowCommandSubstitution = true`));
  assert.ok(!OWN_TOOLS.some((tool) => /plan|ask_user|activate_skill|memory|agent/.test(tool)), "none of its plan, question, skill, memory or sub-agent tools");
  assert.equal(geminiPolicy("opensourcebook").split("[[rule]]").length - 1, 2, "without a workspace, Open Sourcebook's tools only");
});

test("its settings in a workspace: its tool sandbox on, never the whole program in a sandbox", () => {
  const settings = geminiSettings({ ...base, workspace: ownWorkspace("/w", "/s") });
  assert.deepEqual(settings.security, { toolSandboxing: true });
  assert.deepEqual(settings.tools, { sandbox: false });
  assert.equal(geminiSettings({ ...base, workspace: { access: "full", connectorPort: 0 } }).security, undefined, "only under its own lock");
});

test("what its sandbox opens for a PATH entry: the folder above one named bin, so /bin opens the whole disk", () => {
  const same = (p: string) => p;
  assert.equal(pathOpens("/bin", same), "/");
  assert.equal(pathOpens("/opt/homebrew/bin", same), "/opt/homebrew");
  assert.equal(pathOpens("/usr/sbin", same), "/usr/sbin");
});

test("its own lock: on macOS, with no check first; never elsewhere, where its sandbox is another one", () => {
  assert.deepEqual(geminiAdapter({ bin: "/nonexistent/gemini", platform: "darwin" }).ownLock, { note: GEMINI_OWN });
  assert.equal(geminiAdapter({ bin: "/nonexistent/gemini", platform: "linux" }).ownLock, undefined);
  assert.equal(geminiAdapter({ bin: "/nonexistent/gemini", platform: "win32" }).ownLock, undefined);
});

test("a workspace turn's PATH: its links first, nothing that opens the disk or the home folder, what is named beside the folder last", { skip: process.platform === "win32" && "its lock and PATH are built for macOS; Windows paths differ" }, () => {
  const same = (p: string) => p;
  const path = geminiOwnPath(["/Users/me/.npm-global/bin", "/bin", "/usr/bin", "/opt/homebrew/bin", "/Users/bin", "/Users", "relative/bin", "", "/usr/bin"].join(":"), "/Users/me", "/state/turn/shell", ["/job/sources", "/job/README.md", "/scenes/bin", "/scenes/node_modules"], same);
  assert.deepEqual(path.split(":"), ["/state/turn/shell", "/usr/bin", "/opt/homebrew/bin", "/job/sources", "/job/README.md", "/scenes/node_modules"]);
});

test("the toolkit for its shell: osb as a script of the turn's own, its files opened to read, never its bin folder", { skip: process.platform === "win32" && "its lock and PATH are built for macOS; Windows paths differ" }, () => {
  assert.equal(osbScript("/r/scenes"), `#!/bin/sh\nexec node --preserve-symlinks --preserve-symlinks-main --experimental-strip-types --no-warnings '/r/scenes/src/toolkit/cli.ts' "$@"\n`);
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-gemini-kit-"));
  mkdirSync(join(dir, "bin"));
  mkdirSync(join(dir, "src"));
  try {
    assert.deepEqual(toolkitOpens([join(dir, "bin"), join(dir, "src"), join(dir, "missing")]), [join(dir, "src")]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a workspace turn starts through env, so its PATH is exactly its own whatever the connector puts first", { skip: process.platform === "win32" && "its lock and PATH are built for macOS; Windows paths differ" }, () => {
  assert.deepEqual(withOwnPath("/x/gemini", ["--a", "b"], "/l:/usr/bin"), { bin: "/usr/bin/env", args: ["PATH=/l:/usr/bin", "/x/gemini", "--a", "b"] });
});

test("a workspace turn's shell links: the programs of /bin by name, and node when nothing kept has it", { skip: process.platform === "win32" && "its lock and PATH are built for macOS; Windows paths differ" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-gemini-links-"));
  const bin = join(dir, "sysbin");
  mkdirSync(bin);
  writeFileSync(join(bin, "sh"), "");
  writeFileSync(join(bin, "cat"), "");
  try {
    const links = writeShellLinks(join(dir, "links"), "/nonexistent/bin", "/Users/me", bin);
    assert.ok(["sh", "cat", "node", "osb"].every((name) => readdirSync(links).includes(name)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("its program by its full path, found on the person's PATH", { skip: process.platform === "win32" && "its lock and PATH are built for macOS; Windows paths differ" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-gemini-found-"));
  writeFileSync(join(dir, "gemini"), "");
  try {
    assert.equal(foundOn("gemini", `/nonexistent:${dir}`), join(dir, "gemini"));
    assert.equal(foundOn("/abs/gemini", dir), "/abs/gemini");
    assert.equal(foundOn("gemini", "/nonexistent"), "gemini");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a workspace turn: refused unless under its own lock; with it, its PATH narrowed, the folder note in its prompt, its own tools logged", { skip: process.platform !== "darwin" && "its lock is built for macOS only" }, async () => {
  const state = mkdtempSync(join(tmpdir(), "opensourcebook-gemini-state-"));
  const job = mkdtempSync(join(tmpdir(), "opensourcebook-gemini-job-"));
  const work = join(job, "work");
  const sources = join(job, "sources");
  mkdirSync(work);
  mkdirSync(sources);
  const own = JSON.stringify({ type: "tool_use", timestamp: at, tool_name: "run_shell_command", tool_id: "c0", parameters: { command: "ls sources" } });
  const cli = fakeCli([{ args: "--output-format stream-json", out: `${[own, ...TURN].join("\n")}\n` }]);
  try {
    const boxed = await geminiAdapter({ bin: cli.bin, stateDir: state, platform: "darwin" }).run({ ...base, cwd: work, workspace: { access: "full", connectorPort: 0 } }).done;
    assert.equal(boxed.ok, false, "never in the box: it has no boxing");
    const lines: string[] = [];
    const end = await geminiAdapter({ bin: cli.bin, stateDir: state, platform: "darwin" }).run({ ...base, cwd: work, onOwnTool: (what) => lines.push(what), workspace: ownWorkspace(work, sources) }).done;
    assert.equal(end.ok, true);
    assert.deepEqual(lines, ["run_shell_command ls sources"], "its own tools, never Open Sourcebook's");
    const path = cli.env().find((line) => line.startsWith("PATH="))!.slice(5).split(":");
    assert.ok(cli.calls().every((call) => call.startsWith("--output-format")), "the program itself, started through env, with no check first");
    assert.match(path[0]!, /gemini-turn-.*shell$/);
    assert.ok(!path.includes("/bin"), "never /bin, which opens the whole disk");
    assert.equal(path.at(-1), realPath(sources), "what is named beside the folder, to read");
    const prompt = cli.env().find((line) => line.startsWith("GEMINI_SYSTEM_MD="))!.slice(17);
    assert.ok(prompt.startsWith(state), "its own files where its shell can't reach them");
    assert.ok(!existsSync(prompt), "removed when the turn ends");
    assert.ok(!existsSync(join(work, ".gemini")));
    assert.ok(GEMINI_FOLDER_NOTE.includes("read it with your shell"));
  } finally {
    cli.remove();
    rmSync(state, { recursive: true, force: true });
    rmSync(job, { recursive: true, force: true });
  }
});

/** A home folder of the test's own, with `files` (paths under it, joined with node:path) written in it. */
function homeWith(files: Record<string, string>): string {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-gemini-signin-"));
  for (const [path, text] of Object.entries(files)) {
    const parts = path.split("/");
    mkdirSync(join(home, ...parts.slice(0, -1)), { recursive: true });
    writeFileSync(join(home, ...parts), text);
  }
  return home;
}

test("whether it is signed in: the way its settings name and what that way needs, only by presence", () => {
  const cases: Array<[string, Record<string, string>, NodeJS.ProcessEnv, ReturnType<typeof geminiSignIn>]> = [
    ["nothing set up", {}, {}, { signedIn: false }],
    ["a Google account with its sign-in file", { ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "oauth-personal" } } }), ".gemini/oauth_creds.json": "{\"refresh_token\":\"x\"}" }, {}, { signedIn: true }],
    ["a Google account picked, no sign-in file", { ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "oauth-personal" } } }) }, {}, { signedIn: false }],
    ["a Google account picked, an empty sign-in file", { ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "oauth-personal" } } }), ".gemini/oauth_creds.json": "" }, {}, { signedIn: false }],
    ["a Google account kept in the keychain", { ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "oauth-personal" } } }) }, { GEMINI_FORCE_ENCRYPTED_FILE_STORAGE: "true" }, {}],
    ["a key picked, in the environment", { ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "gemini-api-key" } } }) }, { GEMINI_API_KEY: "k" }, { apiKey: true }],
    ["a key picked, in its .env", { ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "gemini-api-key" } } }), ".gemini/.env": "# mine\nexport GEMINI_API_KEY='k'\n" }, {}, { apiKey: true }],
    ["a key picked, none found (it may be in its keychain)", { ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "gemini-api-key" } } }), ".gemini/.env": "GEMINI_API_KEY=\n" }, {}, {}],
    ["no way picked, a key in ~/.env", { ".env": "GEMINI_API_KEY=k\n" }, {}, { apiKey: true }],
    ["Vertex AI with nothing", { ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "vertex-ai" } } }) }, {}, { signedIn: false }],
    ["Vertex AI with a project and location", { ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "vertex-ai" } } }) }, { GOOGLE_CLOUD_PROJECT: "p", GOOGLE_CLOUD_LOCATION: "us" }, { signedIn: true }],
    ["a way not known here", { ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "compute-default-credentials" } } }) }, {}, {}],
    ["settings that are not JSON", { ".gemini/settings.json": "{ nope" }, {}, {}],
    ["settings with comments", { ".gemini/settings.json": `// mine\n${JSON.stringify({ security: { auth: { selectedType: "oauth-personal" } } })}`, ".gemini/oauth_creds.json": "{}" }, {}, { signedIn: true }],
  ];
  for (const [what, files, env, expected] of cases) {
    const home = homeWith(files);
    try {
      assert.deepEqual(geminiSignIn(env, home), expected, what);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }
  const other = homeWith({ "elsewhere/.gemini/oauth_creds.json": "{}", "elsewhere/.gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "oauth-personal" } } }) });
  try {
    assert.deepEqual(geminiSignIn({ GEMINI_CLI_HOME: join(other, "elsewhere") }, other), { signedIn: true }, "its folder where GEMINI_CLI_HOME says");
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});

test("its info says signed in, signed out, on a key or not known, and nothing it signs in with", async () => {
  const cli = fakeCli([{ args: "--version", out: "0.72.0\n" }]);
  const secret = "sk-gemini-SECRET-1234";
  const signedIn = homeWith({ ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "oauth-personal" } } }), ".gemini/oauth_creds.json": JSON.stringify({ access_token: secret }) });
  const onKey = homeWith({ ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "gemini-api-key" } } }), ".gemini/.env": `GEMINI_API_KEY=${secret}\n` });
  const unknown = homeWith({ ".gemini/settings.json": JSON.stringify({ security: { auth: { selectedType: "gemini-api-key" } } }) });
  try {
    const info = async (home: string) => geminiAdapter({ bin: cli.bin, platform: "linux", home, env: {} }).info();
    assert.equal((await info(signedIn)).signedIn, true);
    const key = await info(onKey);
    assert.equal(key.apiKey, true);
    assert.equal(key.signedIn, undefined);
    const told = await info(unknown);
    assert.ok(!("signedIn" in told) && !("apiKey" in told), "not known");
    for (const home of [signedIn, onKey]) assert.ok(!JSON.stringify(await info(home)).includes(secret), "never what it signs in with");
  } finally {
    cli.remove();
    for (const home of [signedIn, onKey, unknown]) rmSync(home, { recursive: true, force: true });
  }
});
