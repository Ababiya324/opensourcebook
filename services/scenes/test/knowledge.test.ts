/** The skills' pages given whole to the video agent at the start of a turn, in its system prompt. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { useChrome } from "../src/chrome.ts";
import { featureEnabled } from "../src/features.ts";
import { DESIGN_FROM_IDEA_PAGE, GIVEN_PAGES, OPENED, PLANNING_POINTER, PROMPT_BYTES, firstPartOf, givenPages, knowledgeFromEnv, knowledgeText, partsOf, replaceSection, shelfNames, withoutStep } from "../src/knowledge.ts";
import { LOOK_STEP_OFF, LOOK_STEP_ON } from "../src/beat-frames.ts";
import { forVideo, notGiven, systemPrompt, turnPrompt } from "../src/prompt.ts";
import { INLINE_PROMPT_BYTES } from "../src/prompt-pages.ts";
import { shelf } from "../src/shelf.ts";
import { examples, readSkill, slicedStyles, slices } from "../src/skills.ts";
import { allStyles, listStyles } from "../src/styles.ts";

useChrome();

const request = (style = "chalkboard") =>
  ({ title: "How a siphon works", brief: "", assumes: [], frame: { width: 1080, height: 1920 }, targetSeconds: 45, style, passages: [{ id: "p1", sourceId: "s", sourceTitle: "Notes", text: "A siphon moves water uphill and over." }], limits: { minScenes: 2, maxScenes: 12, narrationMaxChars: 600, visualMinChars: 20, visualMaxChars: 700, onScreenTextMax: 4 } }) as never;

const built = (style = "chalkboard", workspace: "files" | "full" | undefined = "files") => {
  const video = forVideo(request(style), style === "auto" ? listStyles()[0]!.id : style);
  return { video, prompt: systemPrompt(workspace, [], { video, style: style === "auto" ? listStyles()[0]!.id : style, open: style === "auto" }) };
};

/** A page's paragraphs, without its front matter and the parts the prompt says are elsewhere. */
function paragraphs(path: string, text: string): string[] {
  let body = text.replace(/^---\n[\s\S]*?\n---\n+/, "");
  if (path === "make-a-video/SKILL.md") body = replaceSection(body, "What Open Sourcebook needs from a video", "");
  return body.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length > 0);
}

test("every page listed as given is in the built system prompt, whole, each with the file it is", () => {
  const { video, prompt } = built();
  const expected = ["make-a-video/references/what-viewers-notice.md", "make-a-video/SKILL.md", "teaching/SKILL.md"];
  assert.deepEqual(GIVEN_PAGES, expected);
  assert.deepEqual(givenPages(), expected);
  for (const path of GIVEN_PAGES) {
    assert.ok(prompt.includes(`<page file="skills/${path}">`), `${path} is not marked in the system prompt`);
    const [skill, ...rest] = path.split("/");
    const text = readSkill(skill!, rest.join("/"), video);
    assert.ok(text, `${path} could not be read`);
    for (const p of paragraphs(path, text)) assert.ok(prompt.includes(p), `${path} is missing from the system prompt: "${p.slice(0, 120)}"`);
  }
});

test("the design-from-idea pointer and building-blocks shelf framing respond cleanly to ideaDesign and buildingBlocks switches", () => {
  const style = listStyles()[0]!.id;
  const video = forVideo(request(style), style);
  const withIdea = knowledgeText(video, { style, open: false, features: { ideaDesign: true, buildingBlocks: true } });
  const withoutIdea = knowledgeText(video, { style, open: false, features: { ideaDesign: false, buildingBlocks: false } });
  assert.ok(withIdea.includes("## Designing from the idea") && withIdea.includes(`read_skill make-a-video references/design-from-idea.md`));
  assert.ok(!withIdea.includes(`<page file="skills/${DESIGN_FROM_IDEA_PAGE}">`), "pointed to, never given whole");
  const shelfPartOn = withIdea.slice(withIdea.indexOf("## The pieces on the shelf"), withIdea.indexOf("## Reference: the scene language"));
  const shelfPartOff = withoutIdea.slice(withoutIdea.indexOf("## The pieces on the shelf"), withoutIdea.indexOf("## Reference: the scene language"));
  assert.ok(shelfPartOn.includes("inspectable building block"));
  assert.ok(!withoutIdea.includes("## Designing from the idea"));
  assert.ok(!shelfPartOff.includes("inspectable building block"));
  assert.ok(notGiven(video).includes(DESIGN_FROM_IDEA_PAGE), "a file to open, listed with the rest");
});

test("with teachingPlan off, the pages given whole never send the agent to plan_video or plan_scene, and the steps run on in order", () => {
  const style = listStyles()[0]!.id;
  const video = forVideo(request(style), style);
  const steps = (text: string) => [...text.matchAll(/^(\d+)\. \*\*/gm)].map((m) => Number(m[1]));
  for (const beatFrames of [true, false]) {
    const on = knowledgeText(video, { style, open: false, features: { teachingPlan: true, beatFrames } });
    const off = knowledgeText(video, { style, open: false, features: { teachingPlan: false, beatFrames } });
    assert.match(on, /`plan_video`/);
    assert.ok(on.includes(PLANNING_POINTER));
    assert.doesNotMatch(off, /plan_video|plan_scene|references\/planning\.md/);
    assert.equal(steps(off).length, steps(on).length - 1, "one step fewer");
    assert.deepEqual(steps(off), steps(off).map((_, i) => i + 1), "numbered on");
    assert.ok(off.includes(beatFrames ? LOOK_STEP_ON : LOOK_STEP_OFF), "the step on looking, whatever its number");
  }
  assert.equal(withoutStep("1. **a** x\n2. **b** y\n3. **c** z\n\nafter", "b"), "1. **a** x\n2. **c** z\n\nafter");
});

test("the pages come in the order that serves the agent: viewers, the tools, how to explain, then where the rest is", () => {
  const { prompt } = built();
  const at = (path: string) => prompt.indexOf(`<page file="skills/${path}">`);
  const order = GIVEN_PAGES.map(at);
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(prompt.indexOf("# What Open Sourcebook needs") < at(GIVEN_PAGES[0]!), "the starting instructions come first");
  assert.ok(prompt.indexOf("## The pieces on the shelf") > at("make-a-video/SKILL.md"));
  assert.ok(prompt.indexOf("## The pieces on the shelf") < prompt.indexOf("## How to explain"));
  assert.ok(prompt.indexOf("## How to explain") < at("teaching/SKILL.md"));
  assert.ok(at("teaching/SKILL.md") < prompt.indexOf("## Reference: the scene language"));
  assert.match(prompt, /## Reference: the scene language\n\nThe scene language is a file to open and not given here/);
  // What Open Sourcebook needs is said once, at the top; the video page says where it is.
  assert.equal(prompt.split("Say nothing the sources do not support").length, 2);
  assert.match(prompt, /## What Open Sourcebook needs from a video\n\nAs under What Open Sourcebook needs at the top of these instructions\./);
  assert.ok(prompt.includes("A stop from the person ends the work"), "make-a-video How the pieces fit stays whole");
  assert.doesNotMatch(prompt, /nothing checks it|knowledge to weigh, not rules|How you go about it is yours/);
});

test("the files left to open are pointed to by both ways to open them, and the scene language's own parts and first part come with its pointer", () => {
  const { video, prompt } = built("ink");
  const guide = readSkill("make-a-video", "references/scene-language.md", video)!;
  const parts = partsOf(guide);
  assert.ok(parts.length > 8, "the scene language has its parts");
  assert.ok(prompt.includes(`Its parts, in order: ${parts.join("; ")}.`));
  const first = firstPartOf(guide);
  assert.ok(first.startsWith(`# ${parts[0]}\n`) && first.length > 1_000 && !first.includes(`\n# ${parts[1]}\n`), "the first part, whole and alone");
  assert.ok(prompt.includes(first));
  // The rest of the guide is not in the prompt: only what the pointer holds.
  assert.ok(!prompt.includes(`\n# ${parts[1]}\n`));
  for (const path of [...OPENED.designing, ...OPENED.explaining, ...OPENED.reference]) {
    assert.ok(!prompt.includes(`<page file="skills/${path}">`), `${path} is not given whole`);
    assert.ok(prompt.includes(`- ${path}\n`), `${path} is not listed to open`);
  }
  assert.ok(!prompt.includes("read_skill teaching, or skills/teaching/SKILL.md"), "the teaching page is given, not pointed to");
  for (const path of OPENED.explaining) assert.ok(prompt.includes(`read_skill teaching ${path.slice("teaching/".length)}, or skills/${path}`), `${path} is pointed to with both ways to open it`);
  assert.match(prompt, /read_skill make-a-video references\/scene-language\.md, or skills\/make-a-video\/references\/scene-language\.md/);
});

test("the shelf comes by its pieces' names and their count, not a line each; find_piece shows the sheet", () => {
  const { prompt } = built();
  const pieces = shelf();
  assert.ok(pieces.length > 10);
  const names = shelfNames(pieces);
  assert.ok(names.startsWith(`${pieces.length} pieces: `));
  assert.ok(prompt.includes(names));
  for (const p of pieces) {
    assert.ok(names.includes(`\`${p.name}\``), `${p.name} is not named`);
    assert.ok(!prompt.includes(p.doc), `${p.name}'s own line is on the sheet, not in the prompt`);
  }
  assert.equal(shelfNames([]), "none yet.");
  assert.match(prompt, /find_piece with nothing asked shows the whole sheet/);
});

test("the rest of the skills stay files to open, listed by path, and are not given whole", () => {
  const { video, prompt } = built();
  const rest = notGiven(video);
  assert.ok(!rest.includes("teaching/SKILL.md"), "the teaching page is given, not left as a file");
  for (const f of [...OPENED.designing, ...OPENED.explaining, ...OPENED.reference, "make-a-video/references/depicting.md", "make-a-video/references/examples.md", "make-a-video/references/a-session.md", "make-a-video/references/simulation.md", "make-a-video/references/whiteboard.md", "make-a-video/references/worked-math.md", "media/SKILL.md"]) {
    assert.ok(rest.includes(f), `${f} should be left as a file`);
    assert.ok(prompt.includes(`- ${f}\n`), `${f} is not listed to open`);
    assert.ok(!prompt.includes(`<page file="skills/${f}">`));
  }
  for (const e of examples()) assert.ok(!prompt.includes(e.source.trim()), `the example ${e.name} is not given whole`);
  for (const style of slicedStyles()) for (const s of slices(style)) for (const part of s.scenes) assert.ok(!prompt.includes(part.source.trim()), `the slice ${s.name} is not given whole`);
  assert.ok(!prompt.includes(readSkill("media", undefined, video)!.split("\n").slice(6, 10).join("\n")), "media is not given");
});

test("a style left open says the scene language is for the first style until one is picked; a set style says it is this video's", () => {
  assert.match(built("auto").prompt, /written for the style \w+, the first one, as none is picked yet/);
  assert.match(built("ink").prompt, /written for this video's style, ink, and this frame/);
});

test("the setting turns the pages off, back to the index alone; on by default", () => {
  assert.equal(knowledgeFromEnv({}), true);
  assert.equal(knowledgeFromEnv({ SCENES_AGENT_KNOWLEDGE: "" }), true);
  assert.equal(knowledgeFromEnv({ SCENES_AGENT_KNOWLEDGE: "index" }), false);
  assert.equal(knowledgeFromEnv({ SCENES_AGENT_KNOWLEDGE: "off" }), false);
  const index = systemPrompt("files");
  assert.doesNotMatch(index, /<page file=/);
  assert.match(index, /in skills\/ in your folder, as files/);
});


test("a set style reaches the first message with its description, its own line on how a scene in it looks, and its leanings", () => {
  const first = turnPrompt(request("chalkboard"), listStyles());
  assert.match(first, /Style: chalkboard\. A teacher's slate/);
  assert.match(first, /How a scene in it looks, in its own words: Chalk drawing on a dark green classroom chalkboard/);
  const open = turnPrompt(request("auto"), listStyles());
  assert.match(open, /Style: yours to pick/);
  for (const s of listStyles()) assert.ok(open.includes(`- ${s.id} (${s.label}): ${s.description}`));
});

test("every style's system prompt, with the teaching page given whole, stays within the compactness target", () => {
  let largest = 0, largestEncoded = 0;
  for (const style of [...allStyles().map((s) => s.id), "auto"]) {
    for (const workspace of ["files", "full", undefined] as const) {
      const { prompt } = built(style, workspace);
      assert.ok(prompt.includes('<page file="skills/teaching/SKILL.md">'), `${style}: the teaching page is given`);
      largest = Math.max(largest, Buffer.byteLength(prompt));
      largestEncoded = Math.max(largestEncoded, Buffer.byteLength(JSON.stringify(prompt)));
    }
  }
  assert.ok(largest <= PROMPT_BYTES, `${largest} bytes is over ${PROMPT_BYTES}`);
  // The bundled guidance alone travels inline with room to spare for a project's own skills, never moved to pages.
  assert.ok(largestEncoded * 2 < INLINE_PROMPT_BYTES, `${largestEncoded} encoded bytes leaves too little room under ${INLINE_PROMPT_BYTES}`);
});
