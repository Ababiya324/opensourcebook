/**
 * The person's switch for an agent nothing can hold to its folder: which agents are held on each system (by their own
 * sandbox or the box) and so have no switch, what an unheld agent gets with it off and on, each adapter's command line
 * when it runs open, the switch kept in the connector's own folder, and the route that reads and sets it.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { antigravityAdapter, antigravityArgs, gateDecision, gateLib, gateRules } from "../src/agents/antigravity.ts";
import { claudeAdapter, claudeArgs, WORKSPACE_TOOLS } from "../src/agents/claude.ts";
import { codexAdapter } from "../src/agents/codex.ts";
import { copilotAdapter } from "../src/agents/copilot.ts";
import { CURSOR_OWN_TOOLS, cursorAdapter, cursorArgs, cursorConfig } from "../src/agents/cursor.ts";
import { geminiAdapter } from "../src/agents/gemini.ts";
import { openCodeAdapter, openCodeConfig } from "../src/agents/opencode.ts";
import { apiKeyAdapter } from "../src/agents/apikey.ts";
import { QWEN_OWN_TOOLS, QWEN_WORK_TOOLS, qwenAdapter, qwenArgs } from "../src/agents/qwen.ts";
import { AgentRegistry } from "../src/agents/registry.ts";
import type { AgentAdapter, TurnEnd, TurnSpec } from "../src/agents/types.ts";
import { VIBE_SHELL_TOOLS, vibeAdapter, vibeArgs, vibeSettings } from "../src/agents/vibe.ts";
import type { Box } from "../src/box.ts";
import { OpenSwitches } from "../src/open-switch.ts";
import { createConnector } from "../src/server.ts";
import { openSwitchOf, workspaceAccess, type Hold } from "../src/turns.ts";
import { fakeCli } from "./fake-cli.ts";

const box: Box = { kind: "seatbelt", wrap: (bin, args) => ({ bin, args }) };

/** Every agent as it is made on `platform`: the box only on a Mac, as there is none elsewhere. */
function agentsOn(platform: NodeJS.Platform): { agents: AgentAdapter[]; box: Box | undefined } {
  const here = platform === "darwin" ? box : undefined;
  return {
    box: here,
    agents: [
      claudeAdapter({ platform }),
      codexAdapter(),
      openCodeAdapter({ box: here ?? null }),
      apiKeyAdapter({ box: here ?? null }),
      antigravityAdapter({ platform }),
      cursorAdapter({ platform }),
      copilotAdapter({ platform }),
      geminiAdapter({ platform }),
      qwenAdapter({ platform, sandboxExec: platform === "darwin" }),
      vibeAdapter(),
    ],
  };
}

/** What holds each agent on each system; one left out is held by nothing there. */
const HELD: Record<string, Record<string, Hold>> = {
  darwin: { claude: "own", codex: "own", opencode: "box", apikey: "box", antigravity: "own", cursor: "own", copilot: "own", gemini: "own", qwen: "own" },
  linux: { claude: "own", codex: "own", antigravity: "own", cursor: "own", copilot: "own" },
  win32: { codex: "own", copilot: "own" },
};

test("held on each system: an agent held by its own sandbox or the box gets everything, has no switch and ignores it", () => {
  for (const platform of ["darwin", "linux", "win32"] as const) {
    const { agents, box: here } = agentsOn(platform);
    for (const agent of agents) {
      const held = HELD[platform]![agent.id];
      const off = workspaceAccess(agent, here, false, false);
      assert.equal(off.held, held, `${agent.id} on ${platform}`);
      if (!held) continue;
      assert.equal(off.access, "full", `${agent.id} on ${platform}`);
      assert.equal(openSwitchOf(agent, here, false, false), undefined, `${agent.id} on ${platform} has no switch`);
      assert.deepEqual(workspaceAccess(agent, here, false, true), off, `${agent.id} on ${platform} ignores the switch`);
    }
  }
});

test("not held: the switch is there and off until turned on; on, a workspace runs open; off, as before", () => {
  const unheld: string[] = [];
  for (const platform of ["darwin", "linux", "win32"] as const) {
    const { agents, box: here } = agentsOn(platform);
    for (const agent of agents.filter((a) => !HELD[platform]![a.id])) {
      unheld.push(`${agent.id}@${platform}`);
      const off = workspaceAccess(agent, here, false, false);
      assert.notEqual(off.access, "open");
      assert.notEqual(off.access, "full");
      assert.equal(openSwitchOf(agent, here, false, false)?.on, false, `${agent.id} on ${platform}`);
      const on = workspaceAccess(agent, here, false, true);
      assert.equal(on.access, "open", `${agent.id} on ${platform}`);
      assert.equal(on.reads, true, "what is named beside the folder opens too");
      assert.equal(on.held, undefined);
      assert.equal(openSwitchOf(agent, here, false, true)?.on, true);
      // With workspaces off for everyone there is no switch either.
      assert.equal(openSwitchOf(agent, here, true, true), undefined);
      assert.deepEqual(workspaceAccess(agent, here, true, true), {});
    }
  }
  assert.deepEqual(unheld.sort(), [
    "antigravity@win32", "apikey@linux", "apikey@win32", "claude@win32", "cursor@win32", "gemini@linux", "gemini@win32",
    "opencode@linux", "opencode@win32", "qwen@linux", "qwen@win32", "vibe@darwin", "vibe@linux", "vibe@win32",
  ]);
});

test("what is limited while the switch is off, and what still works, follows what the agent gets without it", () => {
  const vibe = openSwitchOf(vibeAdapter(), undefined, false, false)!;
  assert.deepEqual(vibe.limits, ["commands"], "Vibe has its web and opens the sources by its own rule");
  assert.deepEqual(vibe.keeps, ["tools", "folder", "skills", "longAnswers", "pictures"]);
  const claude = openSwitchOf(claudeAdapter({ platform: "win32" }), undefined, false, false)!;
  assert.deepEqual(claude.limits, ["commands", "web", "sources"]);
  const gemini = openSwitchOf(geminiAdapter({ platform: "linux" }), undefined, false, false)!;
  assert.deepEqual(gemini.limits, ["commands", "web", "sources", "folder"], "no folder at all without it");
  assert.deepEqual(gemini.keeps, ["tools", "pictures"]);
});

const work = join(tmpdir(), "opensourcebook-open-work");
const sources = join(tmpdir(), "opensourcebook-open-sources");
const mcp = { name: "opensourcebook", url: "http://127.0.0.1:8650/mcp/t1", headers: { Authorization: "Bearer s3cret" } };
const openSpec = (extra: Partial<TurnSpec> = {}): TurnSpec => ({
  turnId: "t1",
  systemPrompt: "You are Open Sourcebook's video maker.",
  prompt: "make it",
  cwd: work,
  mcp,
  workspace: { access: "open", connectorPort: 8650, reach: { write: [work], folders: [sources], files: [] } },
  ...extra,
});

test("Claude Code open: all its tools, none of the turn's rules or sandbox, the folders beside it added", () => {
  const args = claudeArgs(openSpec(), join(tmpdir(), "prompt.txt"));
  assert.ok(!args.includes("--restricted"));
  assert.ok(!args.includes("--tools"), "no list cuts its tools down");
  assert.ok(!args.includes("--settings"), "no sandbox and no rules of the turn's");
  assert.deepEqual(args[args.indexOf("--allowedTools") + 1]!.split(","), ["mcp__opensourcebook", ...WORKSPACE_TOOLS]);
  assert.equal(args[args.indexOf("--add-dir") + 1], sources);
  assert.equal(args[args.indexOf("--permission-mode") + 1], "dontAsk");
});

test("OpenCode and the API key open: its shell, files and web allowed anywhere, its web search on, no box", () => {
  const config = openCodeConfig(openSpec(), join(tmpdir(), "p.md")) as { websearch?: boolean; agents: Record<string, { permissions: Array<{ action: string; resource: string; effect: string }> }> };
  assert.equal(config.websearch, undefined);
  const rules = config.agents.opensourcebook!.permissions;
  for (const action of ["shell", "read", "edit", "webfetch", "websearch"]) assert.ok(rules.some((r) => r.action === action && r.effect === "allow"), action);
  assert.deepEqual(rules.at(-1), { action: "external_directory", resource: "*", effect: "allow" });
  assert.ok(!rules.some((r) => r.effect === "deny" && r.action !== "*"), "nothing but the first catch-all is refused");
});

test("Cursor open: its shell, files and web search, its sandbox off, only its own settings shut to writes", () => {
  const args = cursorArgs(openSpec(), join(tmpdir(), "plugin"));
  assert.equal(args[args.indexOf("--sandbox") + 1], "disabled");
  for (const tool of CURSOR_OWN_TOOLS) assert.ok(args[args.indexOf("--allowed-tools") + 1]!.split(",").includes(tool), tool);
  const config = cursorConfig(openSpec(), join(tmpdir(), "own")) as { permissions: { allow: string[]; deny: string[] }; sandbox?: unknown; autoAcceptWebSearch?: boolean };
  assert.ok(config.permissions.allow.includes("Shell(*)"));
  assert.ok(!config.permissions.deny.includes("Shell(*)"));
  assert.ok(config.permissions.deny.every((rule) => rule.startsWith("Write(")));
  assert.equal(config.sandbox, undefined);
  assert.equal(config.autoAcceptWebSearch, true);
});

test("Antigravity open: every tool approved and no sandbox, its gate passing everything", () => {
  const args = antigravityArgs(openSpec());
  assert.ok(args.includes("--dangerously-skip-permissions"));
  assert.ok(!args.includes("--sandbox"));
  assert.ok(!args.includes("--settings"));
  const rules = gateRules(openSpec(), tmpdir());
  assert.equal(rules.open, true);
  assert.equal(gateDecision({ name: "run_command", args: { CommandLine: "ls", BypassSandbox: true } }, rules, {}, gateLib).decision, "auto_approve");
  assert.equal(gateDecision({ name: "write_file", args: { TargetFile: join(tmpdir(), "elsewhere.txt") } }, rules, {}, gateLib).decision, "auto_approve");
});

test("Qwen Code open: its shell, files and web approved, no sandbox", () => {
  const args = qwenArgs(openSpec(), join(tmpdir(), "mcp.json"));
  assert.equal(args[args.indexOf("--approval-mode") + 1], "yolo");
  assert.ok(!args.includes("--sandbox"));
  const excluded = args[args.indexOf("--exclude-tools") + 1]!.split(",");
  assert.deepEqual(excluded, QWEN_OWN_TOOLS.filter((tool) => !QWEN_WORK_TOOLS.includes(tool)));
});

test("Qwen Code and Gemini CLI open are started where their own lock is not, never refused", async () => {
  const cli = fakeCli([{ args: "--output-format stream-json", out: "" }]);
  const folder = mkdtempSync(join(tmpdir(), "opensourcebook-open-run-"));
  try {
    for (const agent of [qwenAdapter({ bin: cli.bin, sandboxExec: false }), geminiAdapter({ bin: cli.bin, platform: "linux", stateDir: folder })]) {
      const end = await agent.run(openSpec({ cwd: folder, workspace: { access: "open", connectorPort: 1 } })).done;
      assert.notEqual(end.detail?.includes("workspace"), true, `${agent.id}: ${end.detail}`);
    }
    assert.equal(cli.calls().length, 2, "both were started");
    assert.ok(!cli.calls()[0]!.includes("--sandbox"));
  } finally {
    cli.remove();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("Mistral Vibe open: its shell on, every call approved, its path rule asking instead of refusing; never a full turn", async () => {
  const files = { systemPrompt: join(tmpdir(), "system.md"), out: join(tmpdir(), "out") };
  const held = { tmp: join(tmpdir(), "vibe-tmp"), files: true, open: true };
  const args = vibeArgs(openSpec(), files, held);
  assert.equal(args[args.indexOf("--approval-policy") + 1], "auto-approve");
  const enabled = args.flatMap((arg, i) => (args[i - 1] === "--enabled-tools" ? [arg] : []));
  for (const tool of VIBE_SHELL_TOOLS) assert.ok(enabled.includes(tool), tool);
  const settings = vibeSettings(openSpec(), ["reply"], held);
  assert.equal(settings.VIBE_OUTSIDE_WORKDIR, "ask");
  const tools = JSON.parse(settings.VIBE_TOOLS!) as Record<string, { permission: string }>;
  assert.equal(tools.bash!.permission, "always");
  assert.equal(tools.task!.permission, "never", "sub-agents stay off");
  // Held off, it is as before: no shell, its path rule refusing.
  const filesOnly = vibeSettings(openSpec(), ["reply"], { ...held, open: false });
  assert.equal(filesOnly.VIBE_OUTSIDE_WORKDIR, "deny");
  assert.equal((JSON.parse(filesOnly.VIBE_TOOLS!) as Record<string, { permission: string }>).bash!.permission, "never");
  const refused = await vibeAdapter({ bin: "vibe-not-here" }).run(openSpec({ workspace: { access: "full", connectorPort: 1 } })).done;
  assert.equal(refused.ok, false);
});

test("the switch is kept in the connector's own folder and read back; with no file it lives only in memory", () => {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-switch-"));
  try {
    const file = join(dir, "state", "open-access.json");
    const switches = new OpenSwitches(file);
    assert.equal(switches.isOn("vibe"), false);
    switches.set("vibe", true);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { on: ["vibe"] });
    assert.equal(new OpenSwitches(file).isOn("vibe"), true);
    switches.set("vibe", false);
    assert.equal(new OpenSwitches(file).isOn("vibe"), false);
    const memory = new OpenSwitches();
    memory.set("x", true);
    assert.equal(memory.isOn("x"), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const TOKEN = "connector-token-0123456789";
const SCENES = "scenes-token-0123456789ab";

/** An agent that records each turn and ends at once. */
function recorded(id: string, extra: Partial<AgentAdapter>): AgentAdapter & { specs: TurnSpec[] } {
  const specs: TurnSpec[] = [];
  return {
    id,
    label: id,
    specs,
    async info() {
      return { installed: true, signedIn: true };
    },
    run(spec) {
      specs.push(spec);
      return { done: Promise.resolve<TurnEnd>({ ok: true }), kill: () => undefined };
    },
    ...extra,
  };
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("the route: the connector's token sets the switch of an agent nothing holds; a held one has none; it is kept and turns use it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-switch-route-"));
  const folder = mkdtempSync(join(tmpdir(), "opensourcebook-switch-work-"));
  const engine = createServer((request, response) => {
    request.resume();
    response.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
  const engineUrl = await listen(engine);
  const loose = recorded("loose", { filesOnly: { note: "its file tools" }, open: { note: "open" } });
  const locked = recorded("locked", { ownLock: { note: "held" }, open: { note: "open" } });
  const file = join(dir, "open-access.json");
  const lines: string[] = [];
  const { server } = createConnector({ token: TOKEN, scenes: { token: SCENES, roots: [] }, agents: new AgentRegistry().register(loose).register(locked), defaults: {}, box, switches: new OpenSwitches(file), log: (line) => lines.push(line) });
  const url = await listen(server);
  const call = (path: string, body: unknown, token = TOKEN) => fetch(`${url}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  const status = async () => ((await (await fetch(`${url}/status`, { headers: { authorization: `Bearer ${TOKEN}` } })).json()) as { agents: Array<Record<string, unknown>> }).agents;
  const turn = (turnId: string, agent: string) => ({ turnId, agent, systemPrompt: "s", prompt: "p", tools: [], callback: { url: `${engineUrl}/v1/agent-turns/${turnId}`, token: "t" }, workspace: { path: folder } });
  try {
    const [before, held] = await status();
    assert.deepEqual([before!.workspaceAccess, before!.hold, before!.openSwitch], ["files", undefined, { on: false, limits: ["commands", "web", "sources"], keeps: ["tools", "folder", "skills", "longAnswers", "pictures"] }]);
    assert.deepEqual([held!.workspaceAccess, held!.hold, held!.openSwitch], ["full", "own", undefined]);

    assert.equal((await call("/agents/loose/open", { on: true }, "wrong-token-0123456789")).status, 401);
    assert.equal((await call("/agents/loose/open", { on: true }, SCENES)).status, 403, "the scenes service's token can't set it");
    assert.equal((await call("/agents/nobody/open", { on: true })).status, 404);
    assert.equal((await call("/agents/loose/open", { on: "yes" })).status, 400);
    assert.equal((await call("/agents/locked/open", { on: true })).status, 409, "a held agent has no switch");
    assert.equal(existsSync(file), false, "nothing kept for any of those");

    assert.deepEqual(await (await call("/agents/loose/open", { on: true })).json(), { ok: true, agent: "loose", on: true });
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { on: ["loose"] });
    const after = (await status())[0]!;
    assert.deepEqual([after.workspaceAccess, (after.openSwitch as { on: boolean }).on], ["open", true]);

    assert.deepEqual(await (await call("/turns", turn("o1", "loose"))).json(), { ok: true, agent: "loose", workspace: true, access: "open" });
    const spec = loose.specs[0]!;
    assert.equal(spec.workspace?.access, "open");
    assert.equal(spec.workspace?.box, undefined, "never in the box");
    assert.ok(lines.some((line) => line.includes("open: nothing holds it, by the person's switch")), "the log says how it ran");

    assert.equal((await call("/agents/loose/open", { on: false })).status, 200);
    await call("/turns", turn("o2", "loose"));
    assert.equal(loose.specs[1]!.workspace?.access, "files");
    assert.ok(lines.some((line) => line.includes("nothing holds it here and its switch is off")));
  } finally {
    server.close();
    engine.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
  }
});
