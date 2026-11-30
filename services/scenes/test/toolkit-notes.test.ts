/**
 * write_beat's answer names the one or two moves of the style's toolkit that fit what a built beat shows and that it
 * leaves unused: a picture with nothing done to it, the source's words written as plain text, a program moved only by
 * frame numbers, a program run again from its start instead of carried on, a small subject. It says nothing when the
 * beat uses the fitting moves. The signals are read from the beat, never from a style's name.
 */
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { themeFrom } from "../engine/render/theme.ts";
import { closeRenderer } from "../pipeline/stages/scene.ts";
import { useChrome } from "../src/chrome.ts";
import { DEFAULT_LIMITS } from "../src/script.ts";
import { listStyles } from "../src/styles.ts";
import { movesOf, needsOf, toolkitNotes, wordsOf } from "../src/toolkit-notes.ts";
import { emptyPictures } from "../src/toolbox/assets.ts";
import { callTool, type ToolContext } from "../src/tools.ts";
import { silentVoice } from "../src/voice.ts";
import { openedDraft } from "./fixtures/opened.ts";
import { passages, seen } from "./fixtures/scenes.ts";

useChrome();
const folder = mkdtempSync(join(tmpdir(), "opensourcebook-toolkit-notes-"));
copyFileSync(join(import.meta.dirname, "fixtures", "documentary-map.png"), join(folder, "photo.png"));
after(async () => {
  await closeRenderer();
  rmSync(folder, { recursive: true, force: true });
});

const QUOTE = "A lever is a stiff bar that turns on a fixed point called the fulcrum.";
const narration = "A lever is a stiff bar that turns on a fixed point, and a small push far from that point lifts a heavy load close to it, every single time.";
const beat = (source: string) => ({ narration, visual: "The lever and what moves it, drawn for this idea.", onScreenText: [], cites: [{ passageId: "p1", quote: QUOTE }], source });

function context(style: string): ToolContext {
  const draft = openedDraft();
  draft.pictures = { ...emptyPictures(), assets: { photo: { name: "photo", file: "photo.png", kind: "found", width: 1200, height: 1320, about: "a map", origin: { source: "test" } } as never } };
  const ctx: ToolContext = {
    request: { id: "tn", title: "Levers", brief: "", assumes: [], frame: { width: 1080, height: 1920 }, targetSeconds: 30, style, passages, limits: DEFAULT_LIMITS } as never,
    draft,
    folder,
    styles: listStyles(),
    voice: silentVoice(),
    step: () => undefined,
    save: () => writeFileSync(join(folder, "draft.json"), JSON.stringify(ctx.draft)),
  };
  return ctx;
}

const toolkitLines = (text: string) => text.split("\n").filter((l) => /your style's toolkit has|`@0 carry`|play each with `do act`/.test(l));

async function written(ctx: ToolContext, source: string, id?: string) {
  const answer = await callTool("write_beat", { ...(id ? { beat: id } : {}), ...beat(source), seen }, ctx);
  assert.equal(answer.isError, undefined, answer.text);
  return toolkitLines(answer.text);
}

test("a picture with nothing done to it, and the source's words as plain text, hear the moves of the toolkit that draw them; a beat using them hears nothing", async () => {
  const ctx = context("documentary");
  const bare = await written(ctx, "@0\nimage photo asset=photo w=600 h=660\n");
  assert.ok(bare.length >= 1 && bare.length <= 2, bare.join("\n"));
  assert.match(bare[0]!, /^This beat shows a picture with nothing done to it: your style's toolkit has "Let a real photograph fill the frame and mark by hand the place the words name" \(`mark`, `tag`\)\.$/);
  // The small picture also hears the move that brings the eye closer, when two lines fit.
  if (bare[1]) assert.match(bare[1], /^Its subject covers \d+% of the frame: your style's toolkit has "Push slowly in on that detail, and keep drifting closer while the voice holds on it" \(`camera`\)\.$/);

  const used = await written(ctx, "@0\nimage photo asset=photo w=1200 h=1320 frame=fill\n@3 keep\nmark ring photo at=0.62,0.30,0.80,0.42\ncamera photo at=0.50,0.20,0.95,0.60 frames=60 drift=0.015\n", "s1");
  assert.deepEqual(used, []);

  const plain = await written(ctx, `@0\ntext q "${QUOTE}" size=big\n`, "s1");
  assert.deepEqual(plain, [`This beat writes the source's own words as plain text: your style's toolkit has "Quote the source as a clipping and sweep a highlighter over the words that matter" (\`clipping\`, \`do highlight\`).`]);
  const clipped = await written(ctx, `@0\nclipping c text="${QUOTE}" source="Notes on simple machines"\n@4 keep\ndo highlight c frames=30\n`, "s1");
  assert.deepEqual(clipped, []);
});

const VALVE = `program valve doc="A flap that opens on its hinge."
  state({open:0});
  group("flap", {x:W/2, y:H/2});
  path("leaf", {parent:"flap", points:rect(0,-12,W*0.4,24), fill:"accent"});
  action("open", [{target:"flap", behavior:"settle", args:{dr:-60, frames:18, bounce:0.3}}], {open:1});
end
`;

test("a program moved only by frame numbers hears of actions; a program run again from its start hears of `@0 carry`; carried and acted, nothing", async () => {
  const ctx = context("flat");
  const keyed = await written(ctx, `program spin doc="A flap that swings."\n  group("flap", {x:W/2, y:H/2});\n  path("leaf", {parent:"flap", points:rect(0,-12,W*0.4,24), fill:"accent"});\n  key("flap", "rotate", T0, 0); key("flap", "rotate", T0 + 30, -60);\nend\n@0\nrun spin s w=900 h=900\n`);
  assert.equal(keyed[0], `This beat's program moves only by frame numbers: your style's toolkit has "Draw a mechanism as a program whose parts move, give it named actions, and play one on the word that causes it, as often as it happens" (\`action\`, \`do act\`).`);

  const acted = await written(ctx, `${VALVE}@0\nrun valve v w=900 h=900\n@4 keep\ndo act v verb=open\n`, "s1");
  assert.deepEqual(acted, []);

  // The next beat runs the same program: when the engine carries it on by itself, nothing is said.
  const next = `${VALVE}@0\nrun valve v w=900 h=900\n@4 keep\ndo act v verb=open\n`;
  assert.deepEqual(await written(ctx, next), []);
  // Drawn again from its start (no transition chosen for it), it hears of `@0 carry`; carried, nothing.
  await withEnv({ SCENES_DISABLE: "autoTransitions" }, async () => {
    const again = await written(ctx, next.replace("w=900", "w=880"), "s2");
    assert.deepEqual(again, ["This beat runs valve again from its start: start it with `@0 carry` and the same run line to keep where it stood, then play its actions with `do act`."]);
    const carried = await written(ctx, next.replace("@0\nrun", "@0 carry\nrun"), "s2");
    assert.deepEqual(carried, []);
  });
});

async function withEnv<T>(env: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  const set = (e: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries(e)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  };
  set(env);
  try {
    return await fn();
  } finally {
    set(saved);
  }
}

test("what a move is for is read from its own snippet, and the signals from the beat, with no style named", () => {
  assert.deepEqual([...wordsOf("@0 carry\nrun valve v\n@4 keep\ndo act v verb=open # here\n")].sort(), ["carry", "do act", "run"]);
  const moves = movesOf([
    { does: "Show a picture and ring a detail.", write: "@0\nimage p asset=a w=10 h=10\n@2 keep\nmark ring p at=0,0,1,1" },
    { does: "Move closer.", write: "camera p frames=30" },
    { does: "A clipping.", write: "@0\nclipping c text=\"x\"" },
  ]);
  assert.deepEqual(moves.map((m) => [m.words, [...m.needs].sort()]), [
    [["mark"], ["picture"]],
    [["camera"], ["close", "picture"]],
    [["clipping"], ["quote"]],
  ]);
  // A small subject only counts for a drawn subject, and a beat using a fitting word hears nothing.
  assert.deepEqual(needsOf({ source: "@0\ntext t \"hi\"", largest: 0.1 }), []);
  assert.deepEqual(needsOf({ source: "@0\nimage p asset=a\ncamera p", largest: 0.1 }), []);
  assert.deepEqual(toolkitNotes(undefined, { source: "@0\nimage p asset=a" }), [], "no move of the style's own to name");
  // At most two lines.
  const all = toolkitNotes(themeFrom("documentary").design?.world?.toolkit, { source: `program x\n  key("a","x",0,1);\nend\n@0\nrun x a\nimage p asset=a\ntext q "${QUOTE}"`, previous: "@0\nrun x a", quotes: [QUOTE], largest: 0.1 });
  assert.equal(all.length, 2);
});
