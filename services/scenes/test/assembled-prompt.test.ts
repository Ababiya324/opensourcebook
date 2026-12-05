/** The assembled request travels whole without growing an agent's command line or environment. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claudeArgs } from "../../agent-connector/src/agents/claude.ts";
import { codexArgs, codexInput } from "../../agent-connector/src/agents/codex.ts";
import { openCodeArgs, openCodeEnv } from "../../agent-connector/src/agents/opencode.ts";
import { antigravityArgs, antigravityInput } from "../../agent-connector/src/agents/antigravity.ts";
import { cursorArgs, cursorPrompt } from "../../agent-connector/src/agents/cursor.ts";
import { copilotArgs, copilotAgent } from "../../agent-connector/src/agents/copilot.ts";
import { geminiArgs } from "../../agent-connector/src/agents/gemini.ts";
import { qwenArgs } from "../../agent-connector/src/agents/qwen.ts";
import { vibeArgs, vibeEnv } from "../../agent-connector/src/agents/vibe.ts";
import { keyConfig, keyEnv } from "../../agent-connector/src/agents/apikey.ts";
import { createDefaultAgents } from "../../agent-connector/src/agents/registry.ts";
import { commandFor } from "../../agent-connector/src/agents/command.ts";
import type { TurnSpec } from "../../agent-connector/src/agents/types.ts";
import { useChrome } from "../src/chrome.ts";
import { appendBannedDefaults } from "../src/banned.ts";
import { forVideo, systemPrompt, turnPrompt } from "../src/prompt.ts";
import { readRequest } from "../src/request.ts";
import { INLINE_PROMPT_BYTES, pagePrompts } from "../src/prompt-pages.ts";
import { allStyles, listStyles } from "../src/styles.ts";
import { listing, type Draft } from "../src/tools.ts";

useChrome();

const quote = (a: string) => `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;

// Request validation bounds counts, but not descriptions, titles, locators, review notes or banned entries.
// Exercise the maximum accepted skills/files/characters and passages/characters, plus large growing fields.
function fixture(style: string) {
  const result = readRequest({
    id: "budget", title: 'A "title" 🧪', brief: "brief ".repeat(10_000), assumes: Array(20).fill("known ".repeat(100)), style,
    skills: Array.from({ length: 8 }, (_, i) => {
      const refs = Object.fromEntries(Array.from({ length: 39 }, (_, j) => [`references/page-${j}.md`, "knowledge"]));
      const prefix = `---\nname: pack-${i}\ndescription: `;
      const suffix = "\n---\nRead all the references.";
      const size = 200_000 - prefix.length - suffix.length - 39 * "knowledge".length;
      const description = 'advice "🧪" '.repeat(20_000).slice(0, size);
      return { name: `pack-${i}`, files: { "SKILL.md": prefix + description + suffix, ...refs } };
    }),
    passages: Array.from({ length: 200 }, (_, i) => ({ id: `p${i}`, sourceId: "s", sourceTitle: "source ".repeat(200), locator: "page ".repeat(200), text: "x".repeat(60_000) })),
  }, allStyles().map(s => s.id));
  if ("problems" in result) throw new Error(result.problems.join("\n"));
  return result.request;
}

const transports = {
  claude: (s: TurnSpec) => claudeArgs(s, "C:/turn/system.md"),
  codex: codexArgs,
  opencode: openCodeArgs,
  antigravity: antigravityArgs,
  cursor: (s: TurnSpec) => cursorArgs(s, "C:/turn/plugin"),
  copilot: (s: TurnSpec) => copilotArgs(s, { mcp: "C:/turn/mcp.json", agentRoot: "C:/turn/agent", agent: "turn", usage: "C:/turn/usage.json" }),
  gemini: (s: TurnSpec) => geminiArgs(s, "C:/turn/policies"),
  qwen: (s: TurnSpec) => qwenArgs(s, "C:/turn/settings.json"),
  vibe: (s: TurnSpec) => vibeArgs(s, { systemPrompt: "C:/turn/system.md", out: "C:/turn/out" }),
  // A pasted API key runs OpenCode's own command line with the model's full name (agents/apikey.ts).
  apikey: (s: TurnSpec) => openCodeArgs({ ...s, model: "openrouter/deepseek/deepseek-chat-v3:free" }),
};
const savedKey = { provider: "openrouter", key: "sk-or-v1-test-not-a-real-key" };

test("every style's assembled request fits every agent transport on every OS without dropping guidance", () => {
  assert.deepEqual(Object.keys(transports).sort(), createDefaultAgents().list().map(a => a.id).sort(), "cover new adapters too");
  const folder = mkdtempSync(join(tmpdir(), "osb-prompt-"));
  let largestSystem = 0, largestTurn = 0, largestLine = 0, largestOldLine = 0;
  let largestStyle = "";
  let largestBody = 0;
  try {
    appendBannedDefaults(folder, Array.from({ length: 400 }, (_, i) => ({ pattern: `default ${i} ${"pattern ".repeat(100)}`, instead: "draw the idea ".repeat(100) })));
    const draft: Draft = { scenes: {}, timings: {}, toolCalls: 0 };
    for (const style of [...allStyles().map(s => s.id), "auto"]) {
      const request = fixture(style);
      const video = forVideo(request, style === "auto" ? listStyles()[0]!.id : style);
      for (const access of [undefined, "files", "full"] as const) {
        const system = systemPrompt(access, request.skills, { video, style, open: style === "auto", bannedFolder: folder }, !!access);
        const prompt = turnPrompt(request, listStyles(), ["revise ".repeat(10_000)], { why: "interrupted", draft }, "polish ".repeat(10_000), { beat: "b1", note: "remake ".repeat(10_000), draft }, !!access);
        if (Buffer.byteLength(system) > largestSystem) largestStyle = style;
        largestSystem = Math.max(largestSystem, Buffer.byteLength(system));
        largestTurn = Math.max(largestTurn, Buffer.byteLength(prompt));
        const spec: TurnSpec = { turnId: "budget", systemPrompt: system, prompt, cwd: "C:/Users/ann/AppData/Local/Open Sourcebook/jobs/budget/work", mcp: { name: "opensourcebook", url: "http://127.0.0.1:8650/mcp/budget", headers: { Authorization: "Bearer token" } }, ...(access ? { workspace: { access, own: access === "full", connectorPort: 8650 } } : {}) };
        const paged = pagePrompts(folder, spec);
        // The stress fixture is far above the inline threshold, so both fields really overflow into pages.
        assert.ok(Buffer.byteLength(JSON.stringify(system)) > INLINE_PROMPT_BYTES && Buffer.byteLength(JSON.stringify(prompt)) > INLINE_PROMPT_BYTES);
        assert.match(paged.systemPrompt, /moved to \d+ pages; nothing was omitted/);
        assert.match(paged.prompt, /moved to \d+ pages; nothing was omitted/);
        const body = Buffer.byteLength(JSON.stringify({ ...spec, ...paged, tools: listing(), callback: { url: "http://127.0.0.1/turns/budget", token: "token" }, timeoutMs: 0 }));
        largestBody = Math.max(largestBody, body);
        assert.ok(body < 2_000_000);
        const empty = { ...spec, systemPrompt: "", prompt: "" };
        for (const [agent, argsOf] of Object.entries(transports)) {
          const args = argsOf(spec);
          assert.deepEqual(args, argsOf(empty), `${style}/${agent}: prompt text must never grow argv`);
          for (const platform of ["darwin", "linux", "win32"] as const) {
            // Include the shortest supported path: an unrecognised batch wrapper via cmd.exe, with double escaping.
            const bin = platform === "win32" ? `C:/turn/node_modules/.bin/${agent}.cmd` : agent;
            const cmd = commandFor(bin, args, {}, platform, { exists: p => p.endsWith(".cmd"), read: () => "custom wrapper" });
            const line = [cmd.bin, ...cmd.args].map(quote).join(" ");
            largestLine = Math.max(largestLine, line.length);
            assert.ok(line.length + 1 < 8_191, `${style}/${agent}/${platform}: ${line.length} exceeds the minimum command line limit`);
            assert.ok(Buffer.byteLength(line) + 1 < 131_072);
            for (const arg of cmd.args) assert.ok(Buffer.byteLength(arg) + 1 < 131_072);
          }
        }
        assert.deepEqual(openCodeEnv(spec, {}, "C:/turn/system.md"), openCodeEnv(empty, {}, "C:/turn/system.md"));
        assert.deepEqual(vibeEnv(spec, [], {}), vibeEnv(empty, [], {}));
        const keyExtra = { env: keyEnv("C:/key", savedKey), config: keyConfig(savedKey) };
        assert.deepEqual(openCodeEnv(spec, {}, "C:/turn/system.md", keyExtra), openCodeEnv(empty, {}, "C:/turn/system.md", keyExtra));
        assert.deepEqual(JSON.parse(codexInput(spec)), { systemPrompt: system, prompt });
        assert.ok(cursorPrompt(spec).includes(system) && cursorPrompt(spec).endsWith(prompt));
        const input = JSON.parse(antigravityInput(spec)).message.content as string;
        assert.ok(input.includes(system) && input.endsWith(prompt));
        assert.ok(copilotAgent(spec).includes(system));
        // The old adapter's developer setting after TOML and Windows argument escaping.
        largestOldLine = Math.max(largestOldLine, quote(`developer_instructions=${JSON.stringify(system)}`).length);
      }
    }
    console.log(JSON.stringify({ largestStyle, largestSystem, largestTurn, largestLine, largestOldLine, largestBody }));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
