/**
 * The skills and their examples: every cookbook scene builds as written on its own narration, with its depicted things
 * answered from the specs it carries; every scene of every slice builds in its style, the second after the first; a
 * style with slices is offered only its own, one without is offered the cookbook; and every skill file the agent is
 * offered can be read.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { answerDepiction, emptyToolbox, wantedIn } from "../engine/language/toolbox.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { kitKinds } from "../pipeline/stages/scene.ts";
import { useChrome } from "../src/chrome.ts";
import { examples, readSkill, readSlice, skillFiles, skills, slicedStyles, slices, writeSkills, type ForVideo } from "../src/skills.ts";
import type { Handoff } from "../engine/language/continuity.ts";
import { existsSync, readFileSync } from "node:fs";
import { listStyles } from "../src/styles.ts";
import { buildScene } from "../src/scene.ts";
import { wordsOf } from "../src/script.ts";
import { estimate } from "../src/voice.ts";

useChrome();
const folder = mkdtempSync(join(tmpdir(), "opensourcebook-scenes-cookbook-"));
after(() => rmSync(folder, { recursive: true, force: true }));

test("there are three skills, each says when it helps, and every file of them can be read and written out", () => {
  assert.deepEqual(skills().map((s) => s.name), ["make-a-video", "media", "teaching"]);
  for (const s of skills()) assert.ok(s.description.length > 60, s.name);
  const video = { language: "# The scene language\n\nfor this style" };
  for (const path of skillFiles(video)) {
    const [skill, ...rest] = path.split("/");
    assert.ok((readSkill(skill!, rest.join("/"), video) ?? "").length > 20, path);
  }
  assert.equal(readSkill("make-a-video", "references/scene-language.md", video), video.language);
  assert.match(readSkill("make-a-video", undefined, video)!, /^---\nname: make-a-video/);
  assert.equal(readSkill("teaching", "../make-a-video/SKILL.md", video), undefined);
  assert.equal(readSkill("nothing", undefined, video), undefined);
  const list = readSkill("make-a-video", "references/examples.md", video)!;
  for (const e of examples()) assert.match(list, new RegExp(`examples/${e.name}\\.md:`));
  assert.ok(examples().length >= 8, `${examples().length} examples`);
  const out = join(folder, "skills");
  writeSkills(out, video);
  assert.equal(readFileSync(join(out, "make-a-video", "references", "scene-language.md"), "utf8"), video.language);
  assert.ok(existsSync(join(out, "teaching", "references", "craft.md")));
  assert.ok(existsSync(join(out, "make-a-video", "references", "examples", "balloon.md")));
});

for (const e of examples()) {
  test(`the cookbook's ${e.name} builds as written in every offered style`, async () => {
   for (const { id: style } of listStyles()) {
    const toolbox = emptyToolbox();
    const wanted = wantedIn(e.source, kitKinds());
    for (const d of e.depictions) {
      const w = wanted.find((x) => x.id === d.id && x.desc === d.desc);
      assert.ok(w, `${e.name}: ${d.id} ("${d.desc}") has a spec but no depict line`);
      assert.deepEqual(answerDepiction(toolbox, w, d.spec, themeFrom(style)), [], `${e.name}: ${d.id}`);
    }
    const scene = { id: "s1", narration: e.narration, onScreenText: [], visual: e.about, cites: [] };
    const words = wordsOf(e.narration).length;
    for (const m of e.source.matchAll(/@(\d+)/g)) assert.ok(Number(m[1]) < words, `${e.name}: @${m[1]} is past its ${words} words`);
    const built = await buildScene({ title: e.title, idea: e.about, brief: "", style, frame: { width: 1080, height: 1920 }, scene, timing: estimate(e.narration), toolbox }, e.source, join(folder, e.name, style));
    assert.deepEqual(built.problems, [], `${e.name} in ${style}:\n${built.problems.join("\n")}`);
    assert.equal(built.ok, true);
    // Nothing measured that a viewer would notice: words cut by the edge, too small, or written over other words. A
    // board is larger than the frame on purpose, its camera leaving words behind and stepping back to show it whole.
    const board = /^\s*board\s/m.test(e.source);
    const measured = board ? [] : built.serious.filter((x) => /^(Words cut by the frame edge|Words too small|Writing on top of writing)/.test(x));
    assert.deepEqual(measured, [], `${e.name} in ${style}`);
   }
  });
}

test("a style with slices is offered only its own; a style without, or a video with no style, is offered the cookbook", () => {
  assert.ok(slicedStyles().includes("whiteboard"));
  for (const style of slicedStyles()) assert.ok(listStyles().some((s) => s.id === style), `examples/${style}/ is not a style`);
  const own = slices("whiteboard");
  assert.deepEqual(own.map((s) => s.name), ["raft", "tides"]);
  assert.deepEqual(slices("documentary").map((s) => s.name), ["broad-street", "rosetta"]);
  assert.deepEqual(slices("flat").map((s) => s.name), ["card-payment", "seasons"]);
  assert.deepEqual(slices("blueprint").map((s) => s.name), ["bridge", "toilet"]);
  const sliced: ForVideo = { language: "# The scene language", examples: "whiteboard" };
  const files = skillFiles(sliced).filter((f) => f.startsWith("make-a-video/references/examples/"));
  assert.deepEqual(files, own.map((s) => `make-a-video/references/examples/whiteboard/${s.name}.md`));
  const list = readSkill("make-a-video", "references/examples.md", sliced)!;
  for (const s of own) assert.match(list, new RegExp(`examples/whiteboard/${s.name}\\.md:`));
  assert.match(list, /a whole-video plan, every scene's plan, and the code for two of its scenes/);
  assert.equal(readSkill("make-a-video", "references/examples/balloon.md", sliced), undefined, "the cookbook is not offered beside slices");
  assert.match(readSkill("make-a-video", "references/examples/whiteboard/raft.md", sliced)!, /```scene/);
  const out = join(folder, "sliced");
  writeSkills(out, sliced);
  assert.ok(existsSync(join(out, "make-a-video", "references", "examples", "whiteboard", "tides.md")));
  assert.ok(!existsSync(join(out, "make-a-video", "references", "examples", "balloon.md")));
  // Once every listed style has slices, only a video with no style is left to be offered the cookbook.
  const unsliced = listStyles().find((s) => !slicedStyles().includes(s.id))?.id;
  for (const video of [...(unsliced ? [{ language: "x", examples: unsliced }] : []), { language: "x" }] as ForVideo[]) {
    const offered = skillFiles(video).filter((f) => f.startsWith("make-a-video/references/examples/"));
    assert.deepEqual(offered, examples().map((e) => `make-a-video/references/examples/${e.name}.md`), JSON.stringify(video));
    assert.equal(readSkill("make-a-video", "references/examples/whiteboard/raft.md", video), undefined);
    assert.match(readSkill("make-a-video", "references/examples.md", video)!, /^# The cookbook/);
  }
});

test("a slice's whole-video plan is read from between its markers, as written; a slice without them has none", () => {
  for (const s of slicedStyles().flatMap((style) => slices(style))) {
    const plan = s.videoPlan;
    assert.ok(plan, `${s.name} marks its whole-video plan`);
    assert.ok(s.text.includes(`<!-- video plan -->\n\n${plan}\n\n<!-- end video plan -->`), `${s.name}: as written`);
    for (const field of ["viewer", "goal", "path", "leftOut", "carries", "scenes"]) assert.ok(plan.includes(field), `${s.name}: ${field}`);
    assert.ok(!plan.includes("<!--") && !plan.includes("plan_scene"), `${s.name}: no scene plan in it`);
  }
  const [first] = slices("whiteboard");
  const unmarked = readSlice("whiteboard", "unmarked", first!.text.replace(/<!-- (end )?video plan -->\n/g, ""));
  assert.equal(unmarked.videoPlan, undefined);
  assert.deepEqual(unmarked.plans, first!.plans);
});

for (const style of slicedStyles()) {
  for (const s of slices(style)) {
    test(`the ${style} slice ${s.name} builds as written, each scene after the one before it`, async () => {
      const toolbox = emptyToolbox();
      let previous: Handoff | undefined;
      for (const part of s.scenes) {
        // A slice's pictures are kept by its own job with save_image; the build needs only their names, so each stands
        // on one picture from the fixtures.
        const files = Object.fromEntries([...part.source.matchAll(/\basset=(\S+)/g)].map((m) => [m[1]!, "documentary-map.png"]));
        const assets = { root: join(import.meta.dirname, "fixtures"), files };
        const words = wordsOf(part.narration).length;
        for (const m of part.source.matchAll(/@(\d+)/g)) assert.ok(Number(m[1]) < words, `${s.name} scene ${part.scene}: @${m[1]} is past its ${words} words`);
        const scene = { id: `s${part.scene}`, narration: part.narration, onScreenText: [], visual: s.about, cites: [] };
        const built = await buildScene({ title: s.title, idea: s.about, brief: "", style, frame: { width: 1080, height: 1920 }, scene, timing: estimate(part.narration), toolbox, assets, ...(previous ? { previous } : {})}, part.source, join(folder, "slices", style, s.name, String(part.scene)));
        assert.deepEqual(built.problems, [], `${s.name} scene ${part.scene}:\n${built.problems.join("\n")}`);
        assert.equal(built.ok, true);
        const measured = built.serious.filter((x) => /^(Words cut by the frame edge|Words too small|Writing on top of writing)/.test(x));
        assert.deepEqual(measured, [], `${s.name} scene ${part.scene}`);
        previous = built.handoff;
      }
    });
  }
}

test("an index or a power typed into words on screen is named, since the viewer would see the _ or ^", async () => {
  const narration = "Multiply the moles by Avogadro's number to count them.";
  const scene = { id: "s1", narration, onScreenText: [], visual: "a formula", cites: [] };
  const built = await buildScene({ title: "t", idea: "i", brief: "", style: "chalkboard", frame: { width: 1080, height: 1920 }, scene, timing: estimate(narration), toolbox: emptyToolbox() }, '@0\ntext a "× N_A" size=big\n@4 keep\ntext b "x^2 and H₂O" size=big\n', join(folder, "typed"));
  assert.ok(built.ok, built.problems.join("\n"));
  assert.ok(built.serious.some((w) => /Typed markup shows as itself: "N_A", "x\^2"/.test(w)), built.serious.join("\n"));
});

test("words written on other words fail the scene, named with where and when; words on a shape, or words that replace words, do not", async () => {
  const narration = "Light covers a distance in a time, and the speed is the distance over the time it took to get there.";
  const scene = { id: "s1", narration, onScreenText: [], visual: "two words", cites: [] };
  const build = (source: string, name: string, style = "chalkboard", previous?: Handoff) =>
    buildScene({ title: "t", idea: "i", brief: "", style, frame: { width: 1080, height: 1920 }, scene, timing: estimate(narration), toolbox: emptyToolbox(), ...(previous ? { previous } : {}) }, source, join(folder, "words-on-words", name));
  const stacked = await build('program p doc="Two words in one place."\n  text("one", { x: W / 2, y: H / 2, text: "Speed of light", size: 90 });\n  text("two", { x: W / 2, y: H / 2 + 10, text: "Distance travelled", size: 90 });\nend\n\n@0\nrun p thing w=900 h=900\n', "stacked");
  assert.equal(stacked.ok, false);
  assert.match(stacked.problems.join("\n"), /^line 7: "Speed of light" \(thing\.one, line 7\) and "Distance travelled" \(thing\.two, line 7\) are written on top of each other from \d+\.\d s to \d+\.\d s, at x 0\.\d\d–0\.\d\d, y 0\.\d\d–0\.\d\d of the frame/);
  assert.ok((await build('@0\nbox b "Speed of light" w=600 h=300\n', "label")).ok);
  // On one board, words an earlier scene left are covered by new words unless they are dropped first.
  const first = await build('@0\nboard b1 w=1 h=1\n  circle A "A" at=18,13 w=230 h=230\n  text t1 "Speed of light" size=big at=50,50\n', "board1", "whiteboard");
  assert.ok(first.ok, first.problems.join("\n"));
  const over = await build('@0\nboard b1 w=1 h=1\n  text t2 "Distance travelled" size=big at=50,50\n', "board2", "whiteboard", first.handoff);
  assert.match(over.problems.join("\n"), /"Speed of light" \(t1, left by an earlier scene\) and "Distance travelled" \(t2, line 3\)/);
  const replaced = await build('@0\nboard b1 w=1 h=1\n  text t1 "Speed of light" size=big at=50,50\n@6 keep\ndrop t1\n  text t2 "Distance travelled" size=big at=50,50 into=b1\n', "board3", "whiteboard", first.handoff);
  assert.ok(replaced.ok, replaced.problems.join("\n"));
});
