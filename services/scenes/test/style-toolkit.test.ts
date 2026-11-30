/**
 * A style's toolkit (`design.world.toolkit`): what the style is built to draw and move, each a line and a snippet. The
 * snippets build as written in their own style, the system prompt carries the video's style's toolkit whole and no
 * other style's, the prompt stays within its budget, and about_video answers with the toolkit while the video is
 * planned.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { emptyToolbox } from "../engine/language/toolbox.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { resolveWorld, toolkitStandsAlone, toolkitText, WORLD_TOOLKIT_BYTES } from "../engine/style/world.ts";
import { closeRenderer } from "../pipeline/stages/scene.ts";
import { useChrome } from "../src/chrome.ts";
import { PROMPT_BYTES } from "../src/knowledge.ts";
import { forVideo, systemPrompt } from "../src/prompt.ts";
import { buildScene } from "../src/scene.ts";
import { DEFAULT_LIMITS } from "../src/script.ts";
import { allStyles, listStyles, styleFile } from "../src/styles.ts";
import { callTool, emptyDraft, type ToolContext } from "../src/tools.ts";
import { CARRIED_MECHANISM, carriedMechanismText } from "../src/toolkit-notes.ts";
import { estimate, silentVoice } from "../src/voice.ts";

useChrome();
const folder = mkdtempSync(join(tmpdir(), "opensourcebook-style-toolkit-"));
after(async () => {
  await closeRenderer();
  rmSync(folder, { recursive: true, force: true });
});

type Entry = { does: string; write: string };
const toolkitOf = (style: string): Entry[] => themeFrom(style).design?.world?.toolkit ?? [];
const withToolkit = allStyles().map((s) => s.id).filter((id) => toolkitOf(id).length);

// A picture for snippets that show one, kept as the agent keeps one with save_image.
const fixtures = join(import.meta.dirname, "fixtures");
const assets = { root: fixtures, files: { photo: "documentary-map.png" } };

const request = (style: string) =>
  ({ id: "tk", title: "How a valve works", brief: "", assumes: [], frame: { width: 1080, height: 1920 }, targetSeconds: 45, style, passages: [{ id: "p1", sourceId: "s", sourceTitle: "Notes", text: "A valve lets water one way." }], limits: DEFAULT_LIMITS }) as never;

test("every style with a world offers a compact toolkit, each entry one line and a snippet", () => {
  const worlds = allStyles().map((s) => s.id).filter((id) => (styleFile(id) as { design?: { world?: unknown } }).design?.world);
  assert.ok(worlds.length >= 4, "the styles with worlds");
  assert.deepEqual(withToolkit, worlds, "each style with a world says what it is built to draw and move");
  for (const style of withToolkit) {
    const entries = toolkitOf(style);
    assert.ok(toolkitStandsAlone(entries[0]!.write), `${style}: the first snippet stands on its own`);
    for (const e of entries) assert.ok(!e.does.includes("\n") && e.write.trim().length > 0, `${style}: ${e.does}`);
    const bytes = Buffer.byteLength(toolkitText(themeFrom(style)));
    assert.ok(bytes >= 600 && bytes <= WORLD_TOOLKIT_BYTES, `${style}'s toolkit is ${bytes} bytes`);
  }
});

test("a toolkit that is not a list of one-line entries with snippets is refused", () => {
  const world = structuredClone((styleFile("blueprint") as unknown as { design: { world: Record<string, unknown> } }).design.world);
  const refused = (toolkit: unknown, why: RegExp) => assert.throws(() => resolveWorld({ ...world, toolkit }), why);
  refused([], /at least one entry/);
  refused([{ does: "x", write: "@0\nbox a" , extra: 1 }], /unknown setting/);
  refused([{ does: "two\nlines", write: "@0\nbox a" }], /one line/);
  refused([{ does: "x", write: " " }], /non-empty string/);
  refused(Array.from({ length: 11 }, () => ({ does: "x", write: "@0\nbox a" })), /at most 10/);
  refused(Array.from({ length: 4 }, () => ({ does: "x".repeat(200), write: "y".repeat(400) })), /keep the whole toolkit/);
});

// What a snippet introduces (the things it draws or the board it writes on) and what it uses, so a snippet that does
// not stand alone can be built on the earliest example that carries what it names.
const ID = /^[A-Za-z][\w-]*(?:\.[\w-]+)*$/;
const baseId = (id: string) => id.split(".")[0]!;
const idBearing = new Set(["from", "to", "into", "on", "anchor", "target"]);
function snippetIds(write: string): { defines: Set<string>; names: Set<string> } {
  const defines = new Set<string>();
  const names = new Set<string>();
  for (const raw of write.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("@") || line === "keep") continue;
    const words = line.split(/\s+/);
    const first = words[0]!;
    if (first === "do") {
      for (const word of words.slice(2)) {
        const split = word.indexOf("=");
        if (split > 0) {
          const value = word.slice(split + 1);
          if (idBearing.has(word.slice(0, split)) && ID.test(value)) names.add(baseId(value));
        } else if (ID.test(word)) names.add(baseId(word));
      }
      continue;
    }
    const id = words[1];
    if (!id || !ID.test(id)) continue;
    if (first === "camera" || first === "drop" || first === "set") names.add(baseId(id));
    else defines.add(baseId(id));
  }
  for (const id of defines) names.delete(id);
  return { defines, names };
}

// Each snippet builds as the agent would write it: one that stands alone as a scene, one that does not as a later keep
// state on the earliest example that carries the things it names (or the last one that stands alone when none does).
// A style may give a second, separate example in between, which is no ground for a snippet about the first. The
// narration is long enough for every spoken moment the snippets name.
const narration = "First we look at the whole thing, then we take it apart piece by piece, measure the part that matters, and finally put every piece back where it belongs so you can see it working again from the start.";
for (const style of withToolkit) {
  test(`every snippet of the ${style} toolkit builds in its style`, async () => {
    const snippets = toolkitOf(style);
    for (const [i, e] of snippets.entries()) {
      let source = e.write;
      if (!toolkitStandsAlone(e.write)) {
        const { names } = snippetIds(e.write);
        const alone = snippets.slice(0, i).filter((s) => toolkitStandsAlone(s.write));
        const ground = alone.find((s) => names.size > 0 && [...names].every((id) => snippetIds(s.write).defines.has(id))) ?? alone.at(-1);
        assert.ok(ground, `${style} toolkit ${i} (${e.does}): a snippet that does not stand alone needs one that does`);
        const last = Math.max(...[...ground.write.matchAll(/^@(\d+)/gm)].map((m) => Number(m[1])));
        source = `${ground.write}\n@${last + 2} keep\n${e.write}`;
      }
      for (const m of source.matchAll(/@(\d+)/g)) assert.ok(Number(m[1]) < narration.split(" ").length);
      const scene = { id: "s1", narration, onScreenText: [], visual: e.does, cites: [] };
      const built = await buildScene({ title: "t", idea: e.does, brief: "", style, frame: { width: 1080, height: 1920 }, scene, timing: estimate(narration), toolbox: emptyToolbox(), assets }, `${source}\n`, join(folder, style, String(i)));
      assert.deepEqual(built.problems, [], `${style} toolkit ${i} (${e.does}):\n${source}`);
      assert.equal(built.ok, true);
    }
  });
}

// The carried mechanism about_video gives before the first beat: one beat plays an action with `do act`, the next
// starts with `@0 carry` from where it stood. It builds in every style, and the next beat comes in carried.
test("the mechanism carried across two beats builds as written in every style", async () => {
  const { program, first, next } = CARRIED_MECHANISM;
  for (const { id: style } of allStyles()) {
    const scene = { id: "s1", narration, onScreenText: [], visual: "A flap opens, then shuts.", cites: [] };
    const base = { title: "t", idea: "A flap opens and shuts.", brief: "", style, frame: { width: 1080, height: 1920 }, scene, timing: estimate(narration), toolbox: emptyToolbox(), assets };
    const one = await buildScene(base, `${program}\n${first}\n`, join(folder, "carry", style, "1"));
    assert.deepEqual(one.problems, [], `${style} beat 1`);
    assert.ok(one.handoff, `${style}: beat 1 hands its program on`);
    const two = await buildScene({ ...base, scene: { ...scene, id: "s2" }, previous: one.handoff! }, `${program}\n${next}\n`, join(folder, "carry", style, "2"));
    assert.deepEqual(two.problems, [], `${style} beat 2`);
    assert.ok(two.transition?.mode === "carry" || two.transition?.mode === "continuous", `${style}: beat 2 is carried (${two.transition?.mode})`);
  }
  // As the agent reads it in about_video's answer.
  const text = carriedMechanismText();
  assert.ok(text.includes("    do act v verb=open") && text.includes("    @0 carry") && text.includes('    action("open"'));
});

test("the system prompt carries the video's style's toolkit whole, and no other style's", () => {
  for (const { id: style } of allStyles()) {
    const prompt = systemPrompt("files", [], { video: forVideo(request(style), style), style, open: false });
    const own = toolkitText(themeFrom(style));
    if (own) {
      assert.ok(prompt.includes(`## Your style's toolkit\n\nWhat this video's style, ${style}, is built to draw and move`), style);
      assert.ok(prompt.includes(own), `${style}'s toolkit is given whole`);
      assert.ok(prompt.trimEnd().endsWith(own), `${style}'s toolkit comes last, nearest the work`);
    } else assert.ok(!prompt.includes("## Your style's toolkit"), `${style} has no toolkit to give`);
    for (const other of withToolkit.filter((s) => s !== style)) {
      for (const e of toolkitOf(other)) assert.ok(!prompt.includes(e.does), `${style}'s prompt carries ${other}'s "${e.does}"`);
    }
  }
  // With worlds switched off there is no toolkit to give.
  const off = systemPrompt("files", [], { video: forVideo(request("blueprint"), "blueprint"), style: "blueprint", open: false, features: { styleWorlds: false } });
  assert.ok(!off.includes("## Your style's toolkit"));
});

test("with the largest toolkit, every style's system prompt stays within the prompt budget", () => {
  for (const { id: style } of allStyles()) {
    for (const [access, beside] of [[undefined, false], ["files", false], ["full", false], ["full", true]] as const) {
      const prompt = systemPrompt(access, [], { video: forVideo(request(style), style), style, open: false }, beside);
      assert.ok(Buffer.byteLength(prompt) <= PROMPT_BYTES, `${style}/${access}/${beside}: ${Buffer.byteLength(prompt)} bytes`);
    }
  }
});

function context(style: string): ToolContext {
  const ctx: ToolContext = {
    request: request(style),
    draft: emptyDraft(),
    folder,
    styles: listStyles(),
    voice: silentVoice(),
    step: () => undefined,
    save: () => writeFileSync(join(folder, "draft.json"), JSON.stringify(ctx.draft)),
  };
  return ctx;
}

test("about_video answers first with the toolkit of the video's style while it is planned, and of the style picked", async () => {
  const set = await callTool("about_video", { idea: "A valve lets water only one way." }, context("blueprint"));
  assert.equal(set.isError, undefined, set.text);
  assert.ok(set.text.startsWith("The blueprint style's toolkit:"), set.text.slice(0, 200));
  assert.ok(set.text.includes(toolkitText(themeFrom("blueprint"))));
  assert.ok(set.text.includes(carriedMechanismText()), "the carried mechanism is given while the video is planned");

  const ctx = context("auto");
  const picked = await callTool("about_video", { style: "whiteboard" }, ctx);
  assert.ok(picked.text.startsWith("The whiteboard style's toolkit:"), picked.text.slice(0, 200));
  assert.ok(picked.text.includes(toolkitText(themeFrom("whiteboard"))));
  for (const e of toolkitOf("blueprint")) assert.ok(!picked.text.includes(e.does));

  // Once beats are written, saying the idea again does not repeat it; picking another style does.
  ctx.draft.script!.scenes.push({ id: "b1", narration: "one", onScreenText: [], visual: "", cites: [] });
  const again = await callTool("about_video", { idea: "A valve lets water only one way." }, ctx);
  assert.ok(!again.text.includes("style's toolkit"));
  const other = await callTool("about_video", { style: "flat" }, ctx);
  assert.ok(other.text.startsWith("The flat style's toolkit:"));

  // A style with no toolkit says nothing of one.
  const plain = await callTool("about_video", { idea: "A valve lets water only one way." }, context("ink"));
  assert.ok(!plain.text.includes("style's toolkit"));
});
