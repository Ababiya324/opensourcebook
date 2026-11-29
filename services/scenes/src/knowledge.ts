/**
 * The skills' pages given whole to the video agent at the start of every turn, in its system prompt, through the one
 * path Open Sourcebook already uses for that (the connector's systemPrompt), so it reaches every agent the same way. Read when an
 * agent chose which pages to open, almost none opened more than the main video page and the scene language, and what
 * viewers marked videos down for was written in the pages left shut. So what viewers notice and how an Open Sourcebook
 * video is made with the tools come with the instructions, whole, never condensed, with the design-from-idea guide when
 * that is on. The rest of the skills stay files to open (read_skill, or the folder), each listed by its path: the
 * teaching skill with its references, the scene language for the video's style, depicting, the cookbook, media, the
 * worked session, simulation, whiteboard, worked maths. SCENES_AGENT_KNOWLEDGE=index gives the index alone, as before,
 * to compare.
 *
 * Why only these: the whole prompt travels as one command-line argument for Codex, and the shortest limit on that is
 * Windows's, 32,767 characters for the whole command line (`CreateProcess`). Codex has no file for its developer
 * instructions (its `model_instructions_file` replaces Codex's own base instructions instead of adding to them), so
 * the prompt is held to PROMPT_BYTES, which leaves room for the rest of the command line and for the escaping the
 * instructions get as a setting. What does not fit is opened with read_skill or in skills/, and the prompt says where.
 *
 * What is edited while the pages are put together, and only that: each page's front matter goes, and a part that
 * says again what sits just above or below (what Open Sourcebook needs) becomes a line saying where it is. The pages'
 * own words are otherwise as in their files.
 */
import type { LibraryEntry } from "../engine/language/library.ts";
import { featureEnabled, type FeatureEnv, type FeatureFlags } from "./features.ts";
import { shelf } from "./shelf.ts";
import { readSkill, type ForVideo } from "./skills.ts";

/** The design-from-idea guide loaded into the prompt when `ideaDesign` is enabled. */
export const DESIGN_FROM_IDEA_PAGE = "make-a-video/references/design-from-idea.md";

/** The pages given whole, by their path in the skills folder, in the order they are given. */
export const GIVEN = {
  viewers: ["make-a-video/references/what-viewers-notice.md"],
  designing: [DESIGN_FROM_IDEA_PAGE],
  making: ["make-a-video/SKILL.md"],
} as const;

/** The pages the instructions point to, by their path in the skills folder: files to open, never given here. */
export const OPENED = {
  explaining: ["teaching/SKILL.md", "teaching/references/attention.md", "teaching/references/craft.md", "teaching/references/demonstrate.md", "teaching/references/art-direction.md"],
  reference: ["make-a-video/references/scene-language.md"],
} as const;

/**
 * The most the system prompt may be, in bytes. Codex takes it as one argument of its command line, and the shortest
 * limit on that is Windows's 32,767 characters for the whole line; this leaves room for the rest of the line and for
 * the escaping of the instructions as a setting (a newline is two characters there).
 */
export const PROMPT_BYTES = 28_000;

/** The pages given whole for the active feature switches (gates `design-from-idea.md` on `ideaDesign`). */
export function givenPages(flags?: Partial<FeatureFlags>, env?: FeatureEnv): string[] {
  return [
    ...GIVEN.viewers,
    ...(featureEnabled("ideaDesign", flags, env) ? [...GIVEN.designing] : []),
    ...GIVEN.making,
  ];
}

export const GIVEN_PAGES: readonly string[] = givenPages();

/** Whether the pages are given whole (the default), or only the index of skills (SCENES_AGENT_KNOWLEDGE=index). */
export const knowledgeFromEnv = (env: NodeJS.ProcessEnv = process.env): boolean => !/^(index|off|0|false|no)$/i.test(env.SCENES_AGENT_KNOWLEDGE?.trim() ?? "");

/** The pieces on the shelf by name only, for the instructions: how many there are, and what each is called. */
export const shelfNames = (pieces: LibraryEntry[] = shelf()) => (pieces.length ? `${pieces.length} piece${pieces.length === 1 ? "" : "s"}: ${pieces.map((p) => `\`${p.name}\``).join(", ")}.` : "none yet.");

/** The guide's own parts, by their `# ` headings in order (the title leaves out), so the agent knows what is in the file before it opens it. */
export const partsOf = (guide: string): string[] => [...guide.matchAll(/^# (.+)$/gm)].map((m) => m[1]!.trim()).slice(1);

/** The guide's first part after its title and introduction, whole: the ground the rest stands on. */
export const firstPartOf = (guide: string): string => {
  const at = guide.search(/^# /gm);
  const first = guide.indexOf("\n# ", at + 1);
  const next = guide.indexOf("\n# ", first + 1);
  return first < 0 ? "" : guide.slice(first + 1, next < 0 ? undefined : next + 1).trim();
};

const frontMatterOff = (text: string) => text.replace(/^---\n[\s\S]*?\n---\n+/, "");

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
  const making = replaceSection(page("make-a-video/SKILL.md", video), "What Open Sourcebook needs from a video", "## What Open Sourcebook needs from a video\n\nAs under What Open Sourcebook needs at the top of these instructions.");
  const [teaching, ...taught] = OPENED.explaining;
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
  const written = k.open ? `the style ${k.style}, the first one, as none is picked yet; once you pick another, read_skill (make-a-video, references/scene-language.md) gives it for yours, though most of it is the same in every style` : `this video's style, ${k.style}`;
  const out = [
    "# The pages given whole",
    "",
    ideaDesign
      ? "What follows are pages of the skills, whole, as they are in their files: first what viewers noticed in finished videos, then how to design each scene from the idea, then how an Open Sourcebook video is made with the tools and the pieces on the shelf. After them, where the rest is."
      : "What follows are pages of the skills, whole, as they are in their files: first what viewers noticed in finished videos, then how an Open Sourcebook video is made with the tools and the pieces on the shelf. After them, where the rest is.",
    "",
    "## What viewers notice",
    "",
    ...GIVEN.viewers.map((p) => given(p, page(p, video))),
    ...(ideaDesign
      ? [
          "",
          "## Designing from the idea",
          "",
          given(DESIGN_FROM_IDEA_PAGE, page(DESIGN_FROM_IDEA_PAGE, video)),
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
    `How to explain so a person follows is the teaching skill, a file to open and not given here (${opening(teaching)}), with its references (${taught.map((p) => p.slice(p.lastIndexOf("/") + 1)).join(", ")}) beside it. Open it before writing the words and pictures, and again whenever a beat feels flat or rushed.`,
    "",
    "## Reference: the scene language",
    "",
    `The scene language is a file to open and not given here (${opening(language)}): the whole guide, written for ${written}, and this frame. Open it before writing a scene, and come back to it while writing. Its parts, in order: ${parts.join("; ")}.`,
    "",
    ...(cues.length ? [`A few of its words, to look up there: ${cues.join("; ")}.`, ""] : []),
    `Its first part, whole, as the ground the rest stands on:`,
    "",
    firstPartOf(guide),
  ];
  return out.join("\n");
}

/** A size in tokens, as a rule of thumb: four characters a token. */
export const tokens = (text: string) => Math.round(text.length / 4);
