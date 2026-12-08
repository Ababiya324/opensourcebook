/**
 * Whether a made thing's quotes support what they are cited for, at a maker's end-of-work check
 * (engines/cite-support.ts), with a fake connector: with the setting on, one fresh tool-less turn judges the item's
 * cites; a weak verdict is told to the maker in its one fix round and never blocks the item; a cite the maker left as
 * it was keeps its verdict on the made thing and one it changed has none; with the setting off, or a checker turn that
 * fails, the item is made as before and nothing is marked.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createNullAssetStore } from "../src/assets";
import { AgentWork, forgetAgentStatus } from "../src/chat/agent/work";
import { createAgentFlashcardsMaker } from "../src/engines/flashcards/agent-maker";
import { createFlashcardsDefinition } from "../src/engines/flashcards/definition";
import type { FlashcardSettings } from "../src/engines/flashcards/settings";
import { createAgentQuizMaker } from "../src/engines/quiz/agent-maker";
import { createQuizDefinition, type QuizSettings } from "../src/engines/quiz/definition";
import type { QuizPayload } from "../src/engines/quiz/schema";
import type { CardSet } from "../src/cards/contract";
import { InMemoryUsageSink } from "../src/providers/usage";
import { runEngine } from "../src/studio/registry";
import type { EngineCheckpoint, EngineContext, JsonValue, NodeSource } from "../src/studio/types";
import { FAKE_CONNECTOR_TOKEN, FAKE_CONNECTOR_URL, FAKE_ENGINE_URL, FakeConnector, type FakeAgent } from "./support/fake-connector";

const P1 = "Heat moves from a warmer body to a cooler one until both reach the same temperature. This flow never runs the other way on its own.";
const P2 = "Conduction carries heat through direct contact, while convection carries it by the movement of a fluid such as air or water.";

function source(): NodeSource {
  const texts = [P1, P2];
  let at = 0;
  const chunks = texts.map((text, index) => {
    const chunk = { id: `chunk-${index + 1}`, ord: index, text, locator: { charStart: at, charEnd: at + text.length } };
    at += text.length + 2;
    return chunk;
  });
  const text = texts.join("\n\n");
  return {
    sourceId: "src-1",
    title: "Heat notes",
    envelope: { originalText: text, kind: "text", title: "Heat notes", text, references: [], metadata: {}, accessLevel: "full", depthCap: "light", limitations: [], fetchedAt: "2026-11-17T09:00:00.000Z" },
    chunks,
  };
}

function context<S>(settings: S, type = "flashcards") {
  const entries = new Map<string, JsonValue>();
  const checkpoint: EngineCheckpoint = { get: (key) => entries.get(key), put: async (key, value) => void entries.set(key, JSON.parse(JSON.stringify(value)) as JsonValue) };
  const ctx: EngineContext<S> = {
    jobId: "job-1",
    ownerId: "owner-1",
    node: { id: "node-1", type, title: "How heat moves", prompt: "Teach how heat moves.", settings },
    sources: [source()],
    assumes: [],
    inputs: [],
    services: { assets: createNullAssetStore(), usage: new InMemoryUsageSink(), fetch: async () => new Response(null), now: () => "2026-11-17T09:00:00.000Z", checkpoint, progress: () => undefined },
  };
  return ctx;
}

function work(connector: FakeConnector): AgentWork {
  return new AgentWork({ url: FAKE_CONNECTOR_URL, token: FAKE_CONNECTOR_TOKEN, agent: "claude", callbackUrl: FAKE_ENGINE_URL, timeoutMs: 180_000 }, connector.fetch, {
    pollMs: 20,
    graceMs: 0,
    settleMs: 300,
    maxMissedReads: 2,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 5))),
  });
}

const passing = async () => ({ checked: [], failures: [], warnings: [], mediaChecked: 0, chartErrors: [], valid: true });

function cardSettings(): FlashcardSettings {
  const parsed = createFlashcardsDefinition().parseSettings({ cards: 2 });
  if (!parsed.ok) throw new Error("bad settings");
  return parsed.settings;
}

const flowCard = {
  kind: "recall",
  section: "How heat moves",
  front: [{ type: "text", text: "Which way does heat flow between two bodies?" }],
  back: [{ type: "text", text: "From the warmer to the cooler, in under a minute." }],
  cites: [{ passage: "P1", quote: "Heat moves from a warmer body to a cooler one", block: 1 }],
};
const fluidCard = {
  kind: "recall",
  section: "How heat moves",
  front: [{ type: "text", text: "How does convection carry heat?" }],
  back: [{ type: "text", text: "By the movement of a fluid such as air or water." }],
  cites: [{ passage: "P2", quote: "convection carries it by the movement of a fluid", block: 1 }],
};

/** A run of the flashcards maker: the maker's turns follow `maker`, the checker's turn answers `checker`. */
async function makeSet(options: { on: boolean; checker: (agent: FakeAgent) => Promise<{ ok: boolean; text?: string; problem?: string }>; repair?: (agent: FakeAgent) => Promise<void> }) {
  const prompts: string[] = [];
  let checkerTurns = 0;
  let makerTurns = 0;
  const connector = new FakeConnector(async (agent) => {
    if (agent.body.tools.length === 0) {
      checkerTurns += 1;
      return options.checker(agent);
    }
    makerTurns += 1;
    prompts.push(agent.body.prompt);
    if (makerTurns === 1) {
      await agent.call("write_card", flowCard);
      await agent.call("write_card", fluidCard);
    } else await options.repair?.(agent);
    await agent.call("finish_cards", { title: "Heat" });
    return { ok: true };
  });
  const definition = createFlashcardsDefinition({ makers: [createAgentFlashcardsMaker({ work: work(connector), verify: passing, checksCites: async (ownerId) => options.on && ownerId === "owner-1" })] });
  const result = await runEngine(definition, context(cardSettings()));
  return { result, set: result.output.payload as unknown as CardSet, prompts, checkerTurns: () => checkerTurns, makerTurns: () => makerTurns, connector };
}

const verdicts = (list: unknown[]) => ({ ok: true, text: JSON.stringify({ verdicts: list }) });

beforeEach(() => forgetAgentStatus());

describe("checking that a made thing's quotes support what they are cited for", () => {
  it("tells the maker a weak verdict in its one fix round, never blocks the item, and keeps the verdict on the cite it left as it was", async () => {
    let checked = "";
    const made = await makeSet({
      on: true,
      checker: async (agent) => {
        checked = agent.body.prompt;
        expect(agent.body.tools).toEqual([]);
        return verdicts([
          { item: 1, verdict: "partly", reason: "It says which way heat moves, not how fast." },
          { item: 2, verdict: "supports", reason: "It says exactly this." },
        ]);
      },
    });
    expect(checked).toContain("Sentence: From the warmer to the cooler, in under a minute.");
    expect(checked).toContain(`Passage:\n${P1}`);
    // The passage after it in the same source, as context only.
    expect(checked).toContain(`Surrounding text, just after the passage (context only):\n${P2}`);
    expect(made.checkerTurns()).toBe(1);
    // The one fix round there is, with the verdict and its reason; none after it.
    expect(made.makerTurns()).toBe(2);
    expect(made.prompts[1]).toContain("card 1: another reader of its passage thinks the quote");
    expect(made.prompts[1]).toContain("If it does support the line, keep the line and its cite exactly as they are: never weaken or drop a correct claim to clear a flag");
    expect(made.prompts[1]).toContain("only partly supports what it is cited for (It says which way heat moves, not how fast.)");
    expect(made.prompts[1]).not.toContain("card 2:");
    expect(made.result.report.valid).toBe(true);
    expect(made.set.cards.map((card) => card.cites[0]!.support)).toEqual([
      { verdict: "partly", reason: "It says which way heat moves, not how fast." },
      { verdict: "supports", reason: "It says exactly this." },
    ]);
  });

  it("leaves a cite the maker changed in the fix round without a verdict, and asks no second checker turn", async () => {
    const made = await makeSet({
      on: true,
      checker: async () => verdicts([{ item: 1, verdict: "not", reason: "It never says how fast." }, { item: 2, verdict: "supports" }]),
      repair: async (agent) => {
        const cards = (await agent.call("read_cards")).text;
        const id = /c\d+/.exec(cards)![0];
        expect((await agent.call("change_card", { ...flowCard, id, back: [{ type: "text", text: "From the warmer to the cooler." }] })).isError).toBe(false);
      },
    });
    expect(made.checkerTurns()).toBe(1);
    expect(made.result.report.valid).toBe(true);
    expect(made.set.cards[0]!.cites[0]!.support).toBeUndefined();
    expect(made.set.cards[1]!.cites[0]!.support).toEqual({ verdict: "supports" });
  });

  it("starts no checker turn and adds no round while the setting is off", async () => {
    const made = await makeSet({ on: false, checker: async () => verdicts([{ item: 1, verdict: "not" }]) });
    expect(made.checkerTurns()).toBe(0);
    expect(made.makerTurns()).toBe(1);
    expect(made.set.cards.every((card) => card.cites.every((cite) => cite.support === undefined))).toBe(true);
  });

  it("makes the item as before and marks nothing when the checker's turn fails", async () => {
    const made = await makeSet({ on: true, checker: async () => ({ ok: false, problem: "agentLimit" }) });
    expect(made.checkerTurns()).toBe(1);
    expect(made.makerTurns()).toBe(1);
    expect(made.result.report.valid).toBe(true);
    expect(made.set.cards.every((card) => card.cites.every((cite) => cite.support === undefined))).toBe(true);
  });

  it("does the same for a quiz: the weak verdict reaches its fix round and stays on the question's cite", async () => {
    const prompts: string[] = [];
    const connector = new FakeConnector(async (agent) => {
      if (agent.body.tools.length === 0) return verdicts([{ item: 1, verdict: "not", reason: "It does not say air is the only fluid." }]);
      prompts.push(agent.body.prompt);
      if (prompts.length === 1) {
        await agent.call("plan_quiz", { title: "Heat", questions: 1 });
        const added = await agent.call("write_question", {
          kind: "choice",
          topic: "Ways heat travels",
          prompt: "Warm air rising from a heater carries heat across a room. Which way of carrying heat is that?",
          options: ["Convection", "Conduction", "Insulation", "Evaporation"],
          answer: 0,
          feedback: { correct: "Only air can carry heat this way.", incorrect: "Conduction needs direct contact; here the air moves." },
          cites: [{ passage: "P2", quote: "convection carries it by the movement of a fluid" }],
        });
        expect(added.isError).toBe(false);
      }
      await agent.call("finish_quiz");
      return { ok: true };
    });
    const parsed = createQuizDefinition().parseSettings({ kinds: ["choice"] });
    if (!parsed.ok) throw new Error("bad settings");
    const definition = createQuizDefinition({ makers: [createAgentQuizMaker({ work: work(connector), checksCites: async () => true })] });
    const result = await runEngine(definition, context<QuizSettings>(parsed.settings, "quiz"));
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("question 1: another reader of its passage thinks the quote");
    expect(result.report.valid).toBe(true);
    expect((result.output.payload as unknown as QuizPayload).questions[0]!.cites[0]!.support).toEqual({ verdict: "not", reason: "It does not say air is the only fluid." });
  });
});
