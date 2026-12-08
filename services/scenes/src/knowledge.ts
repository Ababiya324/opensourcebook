/**
 * The skills' pages given whole to the video agent at the start of every turn, in its system prompt, through the one
 * path Open Sourcebook already uses for that (the connector's systemPrompt), so it reaches every agent the same way. Read when an
 * agent chose which pages to open, almost none opened more than the main video page and the scene language, and what
 * viewers marked videos down for was written in the pages left shut. So what viewers notice, how an Open Sourcebook
 * video is made with the tools, and how to explain so a person follows (the teaching skill's own page) come with the
 * instructions, whole, never condensed: left as a file to open, no real video opened the teaching page. The rest of the
 * skills stay files to open (read_skill, or the folder), each listed by its path: designing from the idea (its few
 * essentials said here, and its page pointed to with its parts and when to open it, while that is on), the teaching
 * skill's references, the scene language for the video's style,
 * depicting, the cookbook, media, the worked session, simulation, whiteboard, worked maths. SCENES_AGENT_KNOWLEDGE=index gives the index alone, as before,
 * to compare.
 *
 * Last comes the toolkit of the video's style, whole and only that style's (`design.world.toolkit` in its file): what
 * it is built to draw and move, each a line and a snippet that builds as written. Real videos used none of a style's
 * kits while they were said only on pages to open, so what the agent should reach for is given where it acts.
 *
 * The given pages stay compact to leave attention for the work. Prompts travel on stdin or in files for every
 * agent; command-line limits no longer set the amount of guidance a video can receive.
 *
 * What is edited while the pages are put together, and only that: each page's front matter goes, and a part that
 * says again what sits just above or below (what Open Sourcebook needs) becomes a line saying where it is. The pages'
 * own words are otherwise as in their files.
 */
import type { LibraryEntry } from "../engine/language/library.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { toolkitText } from "../engine/style/world.ts";
import { withLookStep } from "./beat-frames.ts";
import { featureEnabled, type FeatureEnv, type FeatureFlags } from "./features.ts";
import { shelf } from "./shelf.ts";
import { DESIGN_FROM_IDEA_PAGE, readSkill, type ForVideo } from "./skills.ts";
import { allStyles } from "./styles.ts";

/** The page on designing from the idea: too deep to give whole, so pointed to, with its parts, when `ideaDesign` is on. */
export { DESIGN_FROM_IDEA_PAGE };

/** The pages given whole, by their path in the skills folder, in the order they are given. */
export const GIVEN = {
  viewers: ["make-a-video/references/what-viewers-notice.md"],
  making: ["make-a-video/SKILL.md"],
  explaining: ["teaching/SKILL.md"],
} as const;

/** The pages the instructions point to, by their path in the skills folder: files to open, never given here. */
export const OPENED = {
  designing: [DESIGN_FROM_IDEA_PAGE],
  explaining: ["teaching/references/attention.md", "teaching/references/craft.md", "teaching/references/demonstrate.md", "teaching/references/art-direction.md"],
  reference: ["make-a-video/references/scene-language.md"],
} as const;

/** A compactness target for the bundled guidance, not a transport limit. Variable guidance may exceed it. */
export const PROMPT_BYTES = 48_000;

/** The pages given whole. The switches no longer change them: designing from the idea is pointed to, not given. */
export function givenPages(_flags?: Partial<FeatureFlags>, _env?: FeatureEnv): string[] {
  return [...GIVEN.viewers, ...GIVEN.making, ...GIVEN.explaining];
}

export const GIVEN_PAGES: readonly string[] = givenPages();

/** Whether the pages are given whole (the default), or only the index of skills (SCENES_AGENT_KNOWLEDGE=index). */
export const knowledgeFromEnv = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(index|off|0|false|no)$/i.test(env.SCENES_AGENT_KNOWLEDGE?.trim() ?? "");

/** The pieces on the shelf by name only, for the instructions: how many there are, and what each is called. */
export const shelfNames = (pieces: LibraryEntry[] = shelf()) => (pieces.length ? `${pieces.length} piece${pieces.length === 1 ? "" : "s"}: ${pieces.map((p) => `\`${p.name}\``).join(", ")}.` : "none yet.");

/** The guide's own parts, by their `# ` headings in order (the title leaves out), so the agent knows what is in the file before it opens it. */
export const partsOf = (guide: string): string[] => [...guide.matchAll(/^# (.+)$/gm)].map((m) => m[1]!.trim()).slice(1);

/** A page's own sections, by their `## ` headings in order, with any leading number left off. */
export const sectionsOf = (page: string): string[] => [...page.matchAll(/^## (.+)$/gm)].map((m) => m[1]!.replace(/^\d+\.\s*/, "").trim());

/** The guide's first part after its title and introduction, whole: the ground the rest stands on. */
export const firstPartOf = (guide: string): string => {
  const at = guide.search(/^# /gm);
  const first = guide.indexOf("\n# ", at + 1);
  const next = guide.indexOf("\n# ", first + 1);
  return first < 0 ? "" : guide.slice(first + 1, next < 0 ? undefined : next + 1).trim();
};

const frontMatterOff = (text: string) => text.replace(/^---\n[\s\S]*?\n---\n+/, "");

/** A page without the numbered step that opens with this bold head, the steps after it numbered on from its number. */
export function withoutStep(text: string, head: string): string {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => /^\d+\. /.test(l) && l.slice(l.indexOf(" ") + 1).startsWith(`**${head}**`));
  if (at < 0) return text;
  lines.splice(at, 1);
  for (let i = at; i < lines.length && /^\d+\. /.test(lines[i]!); i++) lines[i] = lines[i]!.replace(/^\d+/, (n) => String(Number(n) - 1));
  return lines.join("\n");
}

/** The make-a-video page's step on planning with plan_video and plan_scene, by its head. */
export const PLAN_STEP = "Plan how it teaches, then each scene";
/** The teaching page's pointer to the planning page, which is written for plan_video and plan_scene. */
export const PLANNING_POINTER = "- `references/planning.md`:";

/** The given pages as the `teachingPlan` switch has them: off, without the planning step and pointer, whose tools are not offered then. */
const withPlanning = (text: string, k: Pick<Knowledge, "features" | "env">): string =>
  featureEnabled("teachingPlan", k.features, k.env) ? text : withoutStep(text, PLAN_STEP).split("\n").filter((l) => !l.startsWith(PLANNING_POINTER)).join("\n");

/** A page's `## Heading` section, from its heading to the next of the same level, replaced by `by` (empty drops it). */
export function replaceSection(text: string, heading: string, by: string): string {
  const at = text.indexOf(`\n## ${heading}\n`);
  if (at < 0) throw new Error(`no section "${heading}" to replace`);
  const next = text.indexOf("\n## ", at + 4);
  return text.slice(0, at + 1) + (by ? `${by.trim()}\n` : "") + (next < 0 ? "" : text.slice(next + 1));
}

const page = (path: string, video: ForVideo): string => {
  const [skill, ...rest] = path.split("/");
  const text = readSkill(skill!, rest.join("/"), video);
  if (text === undefined) throw new Error(`the given page ${path} is missing`);
  return frontMatterOff(text).trim();
};

/** One given page, with the line that says which file it is. */
const given = (path: string, text: string) => `<page file="skills/${path}">\n${text.trim()}\n</page>`;

export interface Knowledge {
  /** The video's style when the turn starts: the request's, or the one the agent picked so far, or the first. */
  style: string;
  /** The style is the agent's to pick. */
  open: boolean;
  /** Optional feature switch overrides (defaults to process.env via featuresFromEnv). */
  features?: Partial<FeatureFlags>;
  /** Optional environment overrides for feature resolution. */
  env?: FeatureEnv;
}

/** The shelf intro line, framed as building blocks when `buildingBlocks` is enabled. */
export function shelfIntro(flags?: Partial<FeatureFlags>, env?: FeatureEnv): string {
  if (featureEnabled("buildingBlocks", flags, env)) {
    const fallback = featureEnabled("ideaDesign", flags, env)
      ? " — or fallbacks when designing from the idea finds nothing better —"
      : "";
    return `Each is an inspectable building block you can run (\`run NAME id key=value w= h=\`), take apart, or adapt into a program of your own, shipped with Open Sourcebook or saved on this person's shelf. Treat them as parts to bend to the idea${fallback} rather than finished full-scene templates.`;
  }
  return "Each is a program you run by name in a scene (`run NAME id key=value w= h=`), shipped with Open Sourcebook or saved on this person's shelf, with its settings and its own line on what it is. This is what is there, so you know it.";
}

/** A page's path as the two ways to open it: `read_skill` with the skill and the file, or the file in skills/. */
const opening = (path: string) => {
  const [skill, ...rest] = path.split("/");
  return `read_skill ${skill}${rest.length > 1 || rest[0] !== "SKILL.md" ? ` ${rest.join("/")}` : ""}, or skills/${path}`;
};

/** The pages given whole, put together for the system prompt, in order, and the pointers to the files left to open. */
export function knowledgeText(video: ForVideo, k: Knowledge, pieces: LibraryEntry[] = shelf()): string {
  const ideaDesign = featureEnabled("ideaDesign", k.features, k.env);
  const making = replaceSection(withPlanning(withLookStep(page("make-a-video/SKILL.md", video), k.features, k.env), k), "What Open Sourcebook needs from a video", "## What Open Sourcebook needs from a video\n\nAs under What Open Sourcebook needs at the top of these instructions.");
  const [teaching] = GIVEN.explaining;
  const taught = OPENED.explaining;
  const [language] = OPENED.reference;
  const guide = page(language, video);
  const parts = partsOf(guide);
  // Words of the language that are easy to miss in a long guide, each only while its feature is on.
  const on = (name: Parameters<typeof featureEnabled>[0]) => featureEnabled(name, k.features, k.env);
  const cues = [
    ...(on("continuity") ? ["`@0 carry` takes the parts a scene shares with the one before from where they stood"] : []),
    ...(on("pointing") ? ["`do point id` directs the eye"] : []),
    ...(on("transforms") ? ["`do explode id`, `do dimension id`, `do morph a to=b` take a thing apart, measure it, turn it into another"] : []),
  ];
  // A style still to pick may come as "auto", which has no toolkit of its own.
  const toolkit = allStyles().some((s) => s.id === k.style) ? toolkitText(themeFrom(k.style), k.features, k.env) : "";
  const written = k.open ? `the style ${k.style}, the first one, as none is picked yet; once you pick another, read_skill (make-a-video, references/scene-language.md) gives it for yours, though most of it is the same in every style` : `this video's style, ${k.style}`;
  const out = [
    "# The pages given whole",
    "",
    `${ideaDesign
      ? "What follows are pages of the skills, whole, as they are in their files: first what viewers noticed in finished videos, then designing from the idea in short and where its page is, then how an Open Sourcebook video is made with the tools and the pieces on the shelf, then how to explain so a person follows. After them, where the rest is."
      : "What follows are pages of the skills, whole, as they are in their files: first what viewers noticed in finished videos, then how an Open Sourcebook video is made with the tools and the pieces on the shelf, then how to explain so a person follows. After them, where the rest is."}${toolkit ? " Last, what this video's style is built to draw and move, ready to copy." : ""}`,
    "",
    "## What viewers notice",
    "",
    ...GIVEN.viewers.map((p) => given(p, page(p, video))),
    ...(ideaDesign
      ? [
          "",
          "## Designing from the idea",
          "",
          "How a video is made here: you invent its pictures for its idea, never a layout with new labels, plan them, and draw them with your style's tools.",
          `- Open its page before the first beat, and again for a beat that shows a mechanism or something the sources cite (${opening(DESIGN_FROM_IDEA_PAGE)}); write_beat takes no beat until it is opened once. Its parts: ${sectionsOf(page(DESIGN_FROM_IDEA_PAGE, video)).join("; ")}.`,
          "- Before the first beat, write in about_video's designPlan the one to three inventions that carry the video: their named parts, which move, what the viewer notices.",
          "- Draw a mechanism whose parts really move (a `program` with `action`s played by `do act`, a kit, `depict`), never a named box, an icon or a relabelled shelf piece.",
          "- Rebuild what the sources cite (a table, graph, equation, figure) from its own numbers, built on screen as it is said.",
          `- Cause, then effect: what acts moves first, what reacts follows; one thing moves at a time, then hold while the voice lands. What comes back keeps its id and place${on("continuity") ? " (`@0 carry`)" : ""}.`,
          ...(toolkit ? ["- Where a beat shows what a move of your style's toolkit (last here) draws, use that move."] : []),
        ]
      : []),
    "",
    "## Making an Open Sourcebook video with the tools",
    "",
    given("make-a-video/SKILL.md", making),
    "",
    "## The pieces on the shelf",
    "",
    shelfIntro(k.features, k.env),
    "",
    `On the shelf now: ${shelfNames(pieces)} Each one's settings and its own line on what it is: find_piece with nothing asked shows the whole sheet, \`want\` searches it, \`name\` opens one piece to adapt.`,
    "",
    "## How to explain",
    "",
    `How to explain so a person follows is the teaching skill, given whole here. Its references stay files to open, each when a beat needs it: ${taught.map(opening).join("; ")}.`,
    "",
    given(teaching, withPlanning(page(teaching, video), k)),
    "",
    "## Reference: the scene language",
    "",
    `The scene language is a file to open and not given here (${opening(language)}): the whole guide, written for ${written}, and this frame. Open it before writing a scene, and come back to it while writing. Its parts, in order: ${parts.join("; ")}.`,
    "",
    ...(cues.length ? [`A few of its words, to look up there: ${cues.join("; ")}.`, ""] : []),
    `Its first part, whole, as the ground the rest stands on:`,
    "",
    firstPartOf(guide),
    ...(toolkit
      ? [
          "",
          "## Your style's toolkit",
          "",
          `What ${k.open ? `the style ${k.style}, the first one as none is picked yet, is built to draw and move (about_video answers with the toolkit of the style you pick)` : `this video's style, ${k.style}, is built to draw and move`}, and how its videos are drawn: where a beat shows what a move draws, copy its snippet and bend it to the idea. Each builds as written; one with no \`@\` state of its own goes in a later keep state of the drawing above it.`,
          "",
          toolkit,
        ]
      : []),
  ];
  return out.join("\n");
}

/** A size in tokens, as a rule of thumb: four characters a token. */
export const tokens = (text: string) => Math.round(text.length / 4);
