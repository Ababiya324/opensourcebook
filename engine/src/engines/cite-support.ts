/**
 * Whether a made thing's quotes support what they are cited for (docs/guide/cite-checking.md, "Does the quote support
 * the sentence?"), at a maker's end-of-work check. With the person's setting on, the first check of the whole item
 * asks a fresh turn of their agent, with no tools and nothing but the items (chat/cite-support.ts), to judge each
 * cite that quotes words. A cite judged `partly` or `not` is told to the maker in the one fix round it already has;
 * unlike a quote that is not word for word, it never blocks the item. The verdicts are kept on the job, so a later
 * check of the same item asks no second turn: a cite the maker left as it was keeps its verdict, and one it changed
 * has none. Each verdict is kept on its cite in the made thing, so the players show it as the chat does.
 */
import type { TurnPick } from "../chat/agent/connector";
import { recordWorkUsage, type AgentWork } from "../chat/agent/work";
import { judgeSupport, neighbours, type CiteSupport } from "../chat/cite-support";
import { quoteInPassage, type Passage } from "../sources/passages";
import type { EngineContext, JsonValue, ValidationIssue } from "../studio/types";

/** The issue code of a cite judged as not fully supporting what it is cited for: a warning, never an error. */
export const SUPPORT_CODE = "cite_support";

const KEPT_KEY = "agent:support";

/** Whether the person turned on checking cites for support; off when absent. */
export type ChecksCites = (ownerId?: string) => Promise<boolean>;

/** One cite of a made thing to judge, and the cite itself, which gets the verdict. */
export interface MadeCite {
  /** Where it is, as the maker's fix round names it ("card 3", "question 2"). */
  at: string;
  /** The card, question, point or part it is cited for, in plain words. */
  sentence: string;
  quote: string;
  passage: Passage;
  /** The passages just before and after it in the same source, for the checker's context. */
  before?: string;
  after?: string;
  cite: { support?: CiteSupport };
}

/**
 * A cite of a made thing to judge, when it quotes words that really are in the passage it names (a quote that is not
 * is the word-for-word check's to report); undefined otherwise, or when there are no words it is cited for.
 */
export function madeCite<C extends { passageId?: string; sourceId?: string; chunkId?: string; quote?: string; support?: CiteSupport }>(at: string, sentence: string, cite: C, passages: readonly Passage[]): MadeCite | undefined {
  const quote = cite.quote?.trim();
  const passage = quote ? passageOf(passages, cite) : undefined;
  if (!quote || !passage || !quoteInPassage(quote, passage) || !sentence.trim()) return undefined;
  const same = passages.filter((candidate) => candidate.sourceId === passage.sourceId);
  return { at, sentence: sentence.trim(), quote, passage, ...neighbours(same.map((candidate) => candidate.text), same.indexOf(passage)), cite };
}

/** The passage a cite of a made thing names: by passage id, by chunk, or the source's passage its quote is in. */
export function passageOf(passages: readonly Passage[], cite: { passageId?: string; sourceId?: string; chunkId?: string; quote?: string }): Passage | undefined {
  if (cite.passageId) {
    const named = passages.find((passage) => passage.id === cite.passageId);
    if (named) return named;
  }
  if (cite.chunkId) {
    const chunk = passages.find((passage) => passage.chunkId === cite.chunkId || passage.id === cite.chunkId);
    if (chunk) return chunk;
  }
  const quote = cite.quote?.trim();
  return quote ? passages.find((passage) => passage.sourceId === cite.sourceId && quoteInPassage(quote, passage)) : undefined;
}

/**
 * Judges the item's cites once per job (the first check), puts each verdict on its cite, and answers the warnings for
 * the maker: one per cite judged `partly` or `not`. `revise` asks for the fix round, and only when this call judged
 * them, so no round is added. Setting off, nothing to judge, or a checker turn that fails: nothing is marked.
 */
export async function checkMadeCites(
  ctx: EngineContext<unknown>,
  deps: { work: Pick<AgentWork, "run">; agent: string; checksCites?: ChecksCites | undefined; pick: () => Promise<TurnPick> },
  cites: readonly MadeCite[],
): Promise<{ issues: ValidationIssue[]; revise: boolean }> {
  const none = { issues: [], revise: false };
  if (cites.length === 0 || !deps.checksCites || !(await deps.checksCites(ctx.ownerId).catch(() => false))) return none;
  const checkpoint = ctx.services.checkpoint;
  let kept = readKept(checkpoint?.get(KEPT_KEY));
  let judged = false;
  if (!kept) {
    kept = new Map();
    try {
      const { end, verdicts } = await judgeSupport(deps.work, cites.map((made) => ({ sentence: made.sentence, quote: made.quote, passage: made.passage.text, ...(made.before ? { before: made.before } : {}), ...(made.after ? { after: made.after } : {}) })), {
        turnId: `${ctx.jobId.replace(/[^A-Za-z0-9-]/g, "-").slice(0, 80)}-cites`,
        target: { type: ctx.node.type, id: ctx.node.id },
        pick: await deps.pick(),
        ...(ctx.services.signal ? { signal: ctx.services.signal } : {}),
      });
      await recordWorkUsage(ctx.services.usage, ctx.jobId, end, deps.agent);
      verdicts?.forEach((verdict, index) => kept!.set(keyOf(cites[index]!), verdict));
      judged = verdicts !== undefined;
    } catch (error) {
      // A stop is the job's to handle; anything else leaves the item as it would be without the check.
      if (ctx.services.signal?.aborted) throw error;
      console.warn(`Checking the cites of ${ctx.node.id} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    await checkpoint?.put(KEPT_KEY, [...kept] as unknown as JsonValue);
  }
  const issues: ValidationIssue[] = [];
  for (const made of cites) {
    const verdict = kept.get(keyOf(made));
    if (verdict) made.cite.support = verdict;
    else delete made.cite.support;
    if (verdict?.verdict === "partly" || verdict?.verdict === "not") issues.push({ path: made.at, code: SUPPORT_CODE, severity: "warning", message: supportLine(made, verdict) });
  }
  return { issues, revise: judged && issues.length > 0 };
}

/** The lines the maker's fix round reads for cites judged weak, after its other problems. */
export function supportProblems(issues: readonly ValidationIssue[]): string[] {
  return issues.filter((issue) => issue.code === SUPPORT_CODE).map((issue) => issue.message);
}

function supportLine(made: MadeCite, verdict: CiteSupport): string {
  const how = verdict.verdict === "partly" ? "only partly supports" : "may not support";
  return `${made.at}: another reader of its passage thinks the quote "${made.quote}" ${how} what it is cited for${verdict.reason ? ` (${verdict.reason})` : ""}. That is another reader's opinion, and it may be wrong. Read the passage again. If it does support the line, keep the line and its cite exactly as they are: never weaken or drop a correct claim to clear a flag; a flag you keep stays marked for the person. If it does not, change the wording to what the passage says, cite a passage that does say it, or make it your own words without the cite.`;
}

/** The words in a block or part of a made thing, for the checker: every `text`, `term`, `prompt` and similar string in it. */
export function wordsIn(value: unknown): string {
  const out: string[] = [];
  const visit = (node: unknown, key?: string): void => {
    if (typeof node === "string") {
      if (key && WORD_KEYS.has(key) && node.trim()) out.push(node.trim());
      return;
    }
    if (Array.isArray(node)) return node.forEach((entry) => visit(entry, key));
    if (node && typeof node === "object") for (const [name, entry] of Object.entries(node)) if (name !== "cites") visit(entry, name);
  };
  visit(value);
  return out.join(" ").replace(/\s+/g, " ").slice(0, 2_000);
}

const WORD_KEYS = new Set(["text", "term", "definition", "prompt", "answer", "label", "caption", "items", "cells"]);

function keyOf(made: Pick<MadeCite, "sentence" | "quote" | "passage">): string {
  return `${made.passage.id}\u0000${made.quote}\u0000${made.sentence}`;
}

function readKept(value: JsonValue | undefined): Map<string, CiteSupport> | undefined {
  if (!Array.isArray(value)) return undefined;
  const kept = new Map<string, CiteSupport>();
  for (const entry of value) {
    if (Array.isArray(entry) && typeof entry[0] === "string" && entry[1] && typeof entry[1] === "object" && !Array.isArray(entry[1])) kept.set(entry[0], entry[1] as unknown as CiteSupport);
  }
  return kept;
}
