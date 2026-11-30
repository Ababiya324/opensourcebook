/**
 * Design-first workflow:
 * - `about_video` does not pre-prime the shelf contact sheet when `ideaDesign` is active,
 *   while preserving clean legacy fallback when `ideaDesign` is disabled.
 * - Optional, non-gating `designPlan` persists on `Draft.designPlan` and never blocks Beat 1.
 * - `about_video` before Beat 1 surfaces the active style's world capabilities and on-demand
 *   references (`visual-composition.md`, `banned-defaults.json`, and `find_piece` on demand).
 * - `skills/make-a-video/references/banned-defaults.json` stays on-demand and keeps the system
 *   prompt comfortably under the Windows Codex `PROMPT_BYTES` cap.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { themeFrom } from "../engine/render/theme.ts";
import { worldText } from "../engine/style/world.ts";
import { closeRenderer } from "../pipeline/stages/scene.ts";
import { useChrome } from "../src/chrome.ts";
import { PROMPT_BYTES, givenPages } from "../src/knowledge.ts";
import { forVideo, notGiven, systemPrompt } from "../src/prompt.ts";
import { DEFAULT_LIMITS } from "../src/script.ts";
import { shelf as shelfPieces } from "../src/shelf.ts";
import { shelfToolFraming } from "../src/shelf-tools.ts";
import { readSkill, skillFiles, writeSkills } from "../src/skills.ts";
import { listStyles } from "../src/styles.ts";
import { callTool, emptyDraft, type Draft, type ToolContext } from "../src/tools.ts";
import { openedDraft } from "./fixtures/opened.ts";
import { silentVoice } from "../src/voice.ts";
import { passages, script, sources } from "./fixtures/scenes.ts";

useChrome();

const folder = mkdtempSync(join(tmpdir(), "opensourcebook-design-first-"));
after(async () => {
  await closeRenderer();
  rmSync(folder, { recursive: true, force: true });
});

function makeContext(style = "auto"): ToolContext {
  const ctx: ToolContext = {
    request: {
      id: "df-1",
      title: script.title,
      brief: "how a lever lifts a load",
      assumes: [],
      frame: { width: 1080, height: 1920 },
      targetSeconds: 12,
      style,
      passages,
      limits: DEFAULT_LIMITS,
    },
    draft: openedDraft(),
    folder,
    styles: listStyles(),
    voice: silentVoice(),
    step: () => undefined,
    save: () => writeFileSync(join(folder, "draft.json"), JSON.stringify(ctx.draft)),
  };
  return ctx;
}

async function withEnv<T>(env: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const keys = Object.keys(env);
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("about_video with ideaDesign ON does not dump shelfForIdea before Beat 1 and includes world + on-demand pointers", async () => {
  const ctx = makeContext("auto");
  const answer = await callTool(
    "about_video",
    {
      title: script.title,
      idea: script.idea,
      style: "flat",
    },
    ctx,
  );
  assert.equal(answer.isError, undefined, answer.text);
  assert.equal(answer.images, undefined, "no shelf contact sheet pre-attached before Beat 1");
  assert.equal(ctx.draft.shelfShown, undefined, "shelfShown stays unset");
  assert.ok(answer.text.includes(worldText(themeFrom("flat"))), answer.text);
  assert.match(answer.text, /Plan what this video will show before the first beat\. Open read_skill make-a-video references\/design-from-idea\.md/);
  assert.match(answer.text, /references\/visual-composition\.md/);
  assert.match(answer.text, /references\/banned-defaults\.json/);
  assert.match(answer.text, /find_piece/);

  // Switching to another world style surfaces that world's own capabilities.
  const wb = await callTool("about_video", { style: "whiteboard" }, ctx);
  assert.equal(wb.isError, undefined, wb.text);
  assert.equal(wb.images, undefined);
  assert.ok(wb.text.includes(worldText(themeFrom("whiteboard"))), wb.text);
});

test("about_video accepts and persists optional designPlan, echoes it, and never gates Beat 1 when omitted", async () => {
  // With designPlan provided
  const withPlan = makeContext("auto");
  const plan = "Hero: rigid bar over a fulcrum triangle. Beat 1 stages an asymmetric lever across the lower half; Beat 2 shifts the fulcrum left and lifts the heavy load smoothly.";
  const saved = await callTool(
    "about_video",
    { title: script.title, idea: script.idea, style: "blueprint", designPlan: plan },
    withPlan,
  );
  assert.equal(saved.isError, undefined, saved.text);
  assert.equal(withPlan.draft.designPlan, plan);
  withPlan.draft = JSON.parse(readFileSync(join(folder, "draft.json"), "utf8")) as Draft;
  assert.equal(withPlan.draft.designPlan, plan, "plan survives the job draft save/reload path");
  assert.match(saved.text, /Design plan: Hero: rigid bar over a fulcrum triangle\./);
  assert.ok(saved.text.includes(worldText(themeFrom("blueprint"))), saved.text);

  // Plans are free-form notes, preserved without silent truncation.
  const longPlan = plan.repeat(20);
  await callTool("about_video", { designPlan: longPlan }, withPlan);
  assert.equal(withPlan.draft.designPlan, longPlan);
  await callTool("about_video", { designPlan: plan }, withPlan);

  // Omitting designPlan on a subsequent call keeps the recorded plan; empty string clears it.
  const kept = await callTool("about_video", { title: "Levers in balance" }, withPlan);
  assert.equal(kept.isError, undefined, kept.text);
  assert.equal(withPlan.draft.designPlan, plan);
  assert.match(kept.text, /Design plan: Hero: rigid bar over a fulcrum triangle\./);

  const cleared = await callTool("about_video", { designPlan: "" }, withPlan);
  assert.equal(cleared.isError, undefined, cleared.text);
  assert.equal(withPlan.draft.designPlan, undefined);
  assert.doesNotMatch(cleared.text, /Design plan:/);

  // Without designPlan at all: Beat 1 still succeeds cleanly (non-gating).
  const noPlan = makeContext("flat");
  const about = await callTool("about_video", { title: script.title, idea: script.idea }, noPlan);
  assert.equal(about.isError, undefined, about.text);
  assert.equal(noPlan.draft.designPlan, undefined);
  const beat1 = await callTool("write_beat", { ...script.scenes[0], source: sources.s1 }, noPlan);
  assert.equal(beat1.isError, undefined, beat1.text);
  assert.equal(noPlan.draft.scenes.s1?.built, true);

  // After Beat 1 is written, about_video does not repeat the pre-beat design pointer.
  const afterBeat1 = await callTool("about_video", { title: "Levers revised" }, noPlan);
  assert.equal(afterBeat1.isError, undefined, afterBeat1.text);
  assert.doesNotMatch(afterBeat1.text, /Plan what this video will show before the first beat/);
});

test("legacy ideaDesign disabled fallback still attaches shelfForIdea once before Beat 1", async () => {
  await withEnv({ SCENES_DISABLE: "ideaDesign", SCENES_ONLY: undefined }, async () => {
    const ctx = makeContext("auto");
    const first = await callTool(
      "about_video",
      { title: script.title, idea: script.idea, style: "flat" },
      ctx,
    );
    assert.equal(first.isError, undefined, first.text);
    assert.equal(first.images?.length, 1, "legacy mode attaches whole-shelf contact sheet once");
    assert.equal(ctx.draft.shelfShown, "about_video");
    assert.ok(first.text.includes(shelfToolFraming(shelfPieces().length)), first.text);
    assert.doesNotMatch(first.text, /Plan what this video will show before the first beat/);

    // Calling about_video again does not re-attach the sheet.
    const second = await callTool("about_video", { idea: "Updated idea." }, ctx);
    assert.equal(second.images, undefined);
  });
});

test("banned-defaults.json is valid structured on-demand craft knowledge and stays out of inline systemPrompt", async () => {
  const style = listStyles()[0]!.id;
  const baseReq = {
    title: "How a siphon works",
    brief: "",
    assumes: [],
    frame: { width: 1080, height: 1920 },
    targetSeconds: 45,
    style,
    passages,
    limits: DEFAULT_LIMITS,
  };
  const video = forVideo(baseReq as never, style);

  // Readable via readSkill and via the read_skill tool, listed in skillFiles/notGiven, and copied by writeSkills.
  const rel = "make-a-video/references/banned-defaults.json";
  assert.ok(skillFiles(video).includes(rel), "banned-defaults.json listed in skillFiles");
  assert.ok(!givenPages().includes(rel), "banned-defaults.json is not inlined in GIVEN_PAGES");
  assert.ok(notGiven(video).includes(rel), "banned-defaults.json appears in on-demand notGiven list");

  const raw = readSkill("make-a-video", "references/banned-defaults.json", video);
  assert.ok(raw, "readable via readSkill");
  const parsed = JSON.parse(raw) as {
    version: number;
    purpose: string;
    defaults: { id: string; pattern: string; why: string; instead: string }[];
  };
  assert.equal(parsed.version, 1);
  assert.ok(parsed.purpose.length > 20);
  assert.ok(parsed.defaults.length >= 7);
  const ids = new Set(parsed.defaults.map((d) => d.id));
  for (const required of [
    "generic-bullet-cards",
    "unmotivated-decorative-icons",
    "cramped-margins",
    "disconnected-floating-labels",
    "static-slides-without-motion",
    "uniform-grid-monotony",
    "unfocused-wall-of-text",
  ]) {
    assert.ok(ids.has(required), `missing structural default "${required}"`);
  }
  for (const entry of parsed.defaults) {
    assert.ok(entry.id && entry.pattern.length > 10 && entry.why.length > 10 && entry.instead.length > 10, entry.id);
  }

  // Also readable through the read_skill tool and copied into the agent workspace by writeSkills.
  const ctx = makeContext(style);
  const viaTool = await callTool("read_skill", { skill: "make-a-video", file: "references/banned-defaults.json" }, ctx);
  assert.equal(viaTool.isError, undefined, viaTool.text);
  assert.equal(viaTool.text, raw);

  const copied = join(folder, "skills-copy");
  writeSkills(copied, video);
  const onDisk = join(copied, "make-a-video", "references", "banned-defaults.json");
  assert.ok(existsSync(onDisk), "writeSkills copies banned-defaults.json into agent skills folder");
  assert.equal(readFileSync(onDisk, "utf8"), raw);

  // The reference stays on demand; check raw and escaped transport budgets, including job-folder guidance.
  for (const [st, ws, beside] of [
    ["auto", undefined, false],
    ["auto", "files", false],
    ["ink", "full", false],
    ["auto", "full", true],
  ] as const) {
    const resolved = st === "auto" ? listStyles()[0]!.id : st;
    const v = forVideo({ ...baseReq, style: st } as never, resolved);
    const prompt = systemPrompt(ws, [], { video: v, style: resolved, open: st === "auto" }, beside);
    const bytes = Buffer.byteLength(prompt);
    assert.ok(bytes <= PROMPT_BYTES, `systemPrompt (${bytes} B) must stay <= ${PROMPT_BYTES} B`);
    const setting = `developer_instructions=${JSON.stringify(prompt)}`;
    const quoted = `"${setting.replace(/(\\*)"/g, '$1$1\\"')}"`.length;
    assert.ok(quoted + 2_000 <= 32_767, `escaped prompt plus command overhead is ${quoted + 2_000} characters`);
    // Headroom under the hard budget above. Every offered style is now a world with a toolkit, which has its own size
    // check (style-toolkit.test.ts), so the headroom is measured on the real prompt of an offered style.
    if (!beside) assert.ok(bytes <= 26_000, `systemPrompt (${bytes} B) should stay <= 26,000 B to preserve headroom`);
    assert.ok(!prompt.includes("generic-bullet-cards"), "banned-defaults.json body is not inlined");
    assert.ok(!prompt.includes(`<page file="skills/${rel}">`), "banned-defaults.json is not a given page");
    assert.ok(prompt.includes(`- ${rel}\n`), "banned-defaults.json is discoverable as an on-demand file");
    assert.match(prompt, /designPlan/);
  }
});

test("capabilities follow active switches and references remain available on demand", async () => {
  await withEnv({ SCENES_ONLY: "ideaDesign", SCENES_DISABLE: undefined }, async () => {
    const ctx = makeContext("flat");
    const answer = await callTool("about_video", { idea: script.idea }, ctx);
    assert.match(answer.text, /Enabled capabilities: ideaDesign\./);
    assert.doesNotMatch(answer.text, /World:/);
    assert.equal(answer.images, undefined);
    for (const file of ["references/visual-composition.md", "references/style-worlds.md"]) {
      const ref = await callTool("read_skill", { skill: "make-a-video", file }, ctx);
      assert.equal(ref.isError, undefined, ref.text);
      assert.ok(ref.text.length > 100);
    }
    const piece = shelfPieces()[0]!;
    const found = await callTool("find_piece", { name: piece.name }, ctx);
    assert.equal(found.isError, undefined, found.text);
    assert.ok(found.text.includes(piece.name));
  });
});
