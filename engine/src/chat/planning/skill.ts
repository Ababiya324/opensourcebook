/**
 * The planning skill (docs/VISION.md, "A plan, when a path is wanted";
 * engine/docs/api.md, "Plans"): its command, and what the person changed in
 * a plan by hand, for the person's agent that writes the plan
 * (agent/default-tools.ts).
 */
import type { Message, Plan, StudioRepositories } from "../../studio/repositories";
import type { ChatSkill } from "../skills";
import type { HandItems, PlanSnapshot } from "./edit";
import { isRecord } from "../../net";

export function createPlanningSkill(): ChatSkill {
  return {
    id: "planning",
    label: "plan",
    command: "plan",
    title: "Plan a whole subject",
    group: "plan",
    action: "Make a plan",
    about: "A path through the sources: what to make and in what order, shown first for you to look over and start.",
  };
}

/**
 * The items the person made or changed by hand since this chat last wrote
 * the plan (its newest reply carrying it), and whether the message names
 * one: by @-mention (the items mentioned by id), or by its title in the
 * person's words. A reply that is written over time (the person's agent) says when
 * it last wrote the plan through `wroteAt`, and `until` is when the current
 * turn began: what it changes itself is not by hand.
 */
export async function handItemsIn(
  repos: StudioRepositories,
  chatId: string,
  plan: Plan,
  shown: PlanSnapshot,
  mentionedItems: string[],
  text: string,
  timing: { wroteAt?: (message: Message) => Promise<string>; until?: string } = {},
): Promise<HandItems> {
  const messages = await repos.sessions.listMessages(chatId, { limit: 500 });
  const last = messages.filter((message) => message.role === "assistant" && carriesPlan(message.content, plan.id)).at(-1);
  const wrote = last ? await (timing.wroteAt?.(last) ?? last.createdAt) : undefined;
  const byHand = new Set(wrote ? [...shown.stamps].filter(([, stamp]) => stamp > wrote && (!timing.until || stamp < timing.until)).map(([id]) => id) : []);
  const mentioned = new Set(mentionedItems);
  return {
    byHand,
    named: (item) => mentioned.has(item.key) || (item.title.trim() !== "" && new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(item.title.trim())}($|[^\\p{L}\\p{N}])`, "iu").test(text)),
  };
}

function carriesPlan(content: unknown, planId: string): boolean {
  return isRecord(content) && Array.isArray(content.pieces) && content.pieces.some((piece) => isRecord(piece) && piece.kind === "plan" && piece.planId === planId);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
