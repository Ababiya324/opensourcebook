/**
 * Checking that a reply's quotes support their sentences before the reply is shown (docs/guide/cite-checking.md,
 * "Does the quote support the sentence?"), with the person's setting on. The reply tool (agent/default-tools.ts)
 * asks here once its cites pass the word-for-word check: the same fresh tool-less turn as the on-demand check
 * (cite-support.ts) judges each quoted cite, shown in the turn as a step of its own. Cites judged `partly` or `not`
 * go back to the agent once, with the reasons; its next call is not judged again: a cite it left as it was keeps its
 * verdict, one it changed has none, and the reply says how many it fixed. A checker turn that fails leaves the reply
 * as it would be with the setting off, saying the check failed.
 */
import type { Cite } from "../cards/contract";
import type { Passage } from "../sources/passages";
import type { JsonValue } from "../studio/types";
import type { ToolTurn } from "./agent/tools";
import { checksEveryAnswer, citedSentences, judgeSupport, neighbours, type CiteCheck, type CiteSupport } from "./cite-support";

/** The tool name of the step the check shows as (the web says it in the person's language). */
export const CHECK_STEP = "check_cites";

/** What the reply tool does with a reply that passed the word-for-word check. */
export type BeforeShown =
  /** The setting is off, or there is nothing to judge: shown as it is. */
  | { kind: "as-is" }
  /** Sent back once, with what was judged weak; `note` is kept on the refused step for the next call. */
  | { kind: "send-back"; text: string; note: { group: string; fixed: string; verdicts: JsonValue; weak: JsonValue } }
  /** Shown, with each judged cite's verdict, and how the check went. */
  | { kind: "show"; cites: Cite[]; check: CiteCheck };

interface Judged {
  key: string;
  cite: number;
  sentence: string;
  quote: string;
  passage: string;
  before?: string;
  after?: string;
}

/**
 * The reply's cites judged, or what to send back. Only for a reply written in one call (`more` never set): one sent in
 * parts is already partly on screen, and is checked after it is done, as with the setting off.
 */
export async function supportBeforeShown(turn: ToolTurn, reply: { pieces: readonly unknown[]; cites?: readonly Cite[] }, passages: readonly Passage[], now: () => number = Date.now): Promise<BeforeShown> {
  const { deps } = turn;
  if (!reply.cites?.length || !(await checksBeforeShown(turn))) return { kind: "as-is" };
  const items = judgedItems(reply, passages);
  if (items.length === 0 || !deps.work) return { kind: "as-is" };
  const startedAt = new Date(now()).toISOString();
  const earlier = sentBack(turn);
  if (earlier) {
    // The one round is used: nothing is judged again. A cite left as it was keeps its verdict; a changed one has none.
    const keys = new Set(items.map((item) => item.key));
    const fixed = earlier.weak.filter((key) => !keys.has(key)).length;
    return { kind: "show", cites: marked(reply.cites, items, earlier.verdicts), check: { state: "done", startedAt, endedAt: startedAt, ...(fixed ? { fixed } : {}) } };
  }
  const step = await deps.repos.agentTurns.addStep(turn.turn.id, { tool: CHECK_STEP, label: "Checking the cites" });
  let judged: CiteSupport[] | undefined;
  let problem = "error";
  try {
    const pick = { ...(turn.turn.agent && turn.turn.agent !== "agent" ? { agent: turn.turn.agent } : {}), ...(turn.turn.pick ?? {}) };
    const { end, verdicts } = await judgeSupport(deps.work, items, { turnId: `${turn.turn.id.replace(/[^A-Za-z0-9-]/g, "-").slice(0, 60)}-cites`, target: { type: "cite-check", id: turn.turn.messageId }, pick });
    judged = verdicts;
    problem = end.problem ?? "error";
  } catch (error) {
    console.warn(`Checking the cites of turn ${turn.turn.id} failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  await deps.repos.agentTurns.endStep(step.id, judged ? "done" : "failed");
  const endedAt = new Date(now()).toISOString();
  // A checker that failed: the reply is shown as it would be with the setting off, saying so (Try again is there).
  if (!judged) return { kind: "show", cites: [...reply.cites], check: { state: "failed", startedAt, endedAt, problem } };
  const verdicts = new Map(items.map((item, index) => [item.key, judged![index]!]));
  const weak = items.filter((item) => ["partly", "not"].includes(verdicts.get(item.key)!.verdict));
  if (weak.length === 0) return { kind: "show", cites: marked(reply.cites, items, verdicts), check: { state: "done", startedAt, endedAt } };
  const lines = weak.map((item) => {
    const verdict = verdicts.get(item.key)!;
    return `- "${item.quote}" ${verdict.verdict === "partly" ? "only partly supports" : "may not support"} "${item.sentence}"${verdict.reason ? `: ${verdict.reason}` : ""}`;
  });
  return {
    kind: "send-back",
    text: `Nothing of this call was shown. Another reader of each cited passage thinks these cites may not support what they sit on:\n${lines.join("\n")}\nThat is another reader's opinion, and it may be wrong. Read each passage again. If it does support the sentence, keep the sentence and its cite exactly as they are: never weaken or drop a correct claim to clear a flag; a flag you keep stays marked for the person. If it does not, say only what the passage says, cite a passage that does say it, or move it into a background block (not from the sources, no cites). Then call reply again with the whole reply. It is not checked again.`,
    note: { group: "reply", fixed: "support", verdicts: [...verdicts] as unknown as JsonValue, weak: weak.map((item) => item.key) },
  };
}

/** Whether a reply of this turn is checked before it is shown: the setting is on and there is an agent to check with. */
export async function checksBeforeShown(turn: Pick<ToolTurn, "deps" | "turn">): Promise<boolean> {
  return Boolean(turn.deps.work) && (await checksEveryAnswer(turn.deps.repos, turn.turn.ownerId));
}

/** Whether a reply call of this turn was already sent back for its cites' support: its verdicts and the weak ones. */
export function sentBack(turn: Pick<ToolTurn, "steps">): { verdicts: Map<string, CiteSupport>; weak: string[] } | undefined {
  for (const step of turn.steps) {
    const note = (step.result as { note?: { fixed?: unknown; verdicts?: unknown; weak?: unknown } } | undefined)?.note;
    if (step.tool !== "reply" || note?.fixed !== "support" || !Array.isArray(note.verdicts)) continue;
    const verdicts = new Map((note.verdicts as unknown[]).filter((entry): entry is [string, CiteSupport] => Array.isArray(entry) && typeof entry[0] === "string"));
    return { verdicts, weak: Array.isArray(note.weak) ? note.weak.filter((key): key is string => typeof key === "string") : [] };
  }
  return undefined;
}

function judgedItems(reply: { pieces: readonly unknown[]; cites?: readonly Cite[] }, passages: readonly Passage[]): Judged[] {
  const items: Judged[] = [];
  for (const [cite, sentence] of [...citedSentences(reply.pieces)].sort(([a], [b]) => a - b)) {
    const at = reply.cites?.[cite];
    const quote = at?.quote?.trim();
    const found = quote && at?.chunkId ? passages.findIndex((candidate) => candidate.chunkId === at.chunkId || candidate.id === at.chunkId) : -1;
    const passage = passages[found];
    if (!quote || !passage?.text.trim()) continue;
    const same = passages.filter((candidate) => candidate.sourceId === passage.sourceId);
    items.push({ key: `${passage.id}\u0000${quote}\u0000${sentence}`, cite, sentence, quote, passage: passage.text.trim(), ...neighbours(same.map((candidate) => candidate.text), same.indexOf(passage)) });
  }
  return items;
}

function marked(cites: readonly Cite[], items: readonly Judged[], verdicts: Map<string, CiteSupport>): Cite[] {
  const byCite = new Map(items.flatMap((item) => (verdicts.has(item.key) ? [[item.cite, verdicts.get(item.key)!] as const] : [])));
  return cites.map((cite, index) => {
    const { support: _old, ...rest } = cite as Cite & { support?: CiteSupport };
    const support = byCite.get(index);
    return (support ? { ...rest, support } : rest) as Cite;
  });
}
