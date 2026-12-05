/**
 * The quiz's passages, settings and descriptor, and where the right option
 * sits.
 */
import { describe, expect, it } from "vitest";
import type { NodeSource } from "../src/studio/types";
import type { SourceEnvelope } from "../src/types";
import { createQuizDefinition, parseQuizSettings } from "../src/engines/quiz/definition";
import { createDefaultQuestionKinds } from "../src/engines/quiz/default-kinds";
import { choiceKind, seededRandom, workedKind } from "../src/engines/quiz/kinds";
import { buildPassages, quoteInPassage } from "../src/sources/passages";

const P1 = "Enzymes speed up reactions by lowering the activation energy. They are not used up by the reaction they speed up.";
const P2 = "Each enzyme has an optimum temperature. Above it the enzyme denatures and the rate falls quickly.";
const workedQuestion = {
  target: "t2",
  topic: "Temperature",
  prompt: "An enzyme is heated well past its optimum. Work out what happens.",
  steps: [
    { prompt: "Past the optimum the enzyme…", input: "choice", options: ["denatures", "speeds up"], answer: 0, hint: "Read what happens above the optimum." },
    { prompt: "So the rate…", input: "entries", values: ["falls"] },
  ],
  feedback: { correct: "Above the optimum it denatures and the rate falls.", incorrect: "Above the optimum the enzyme denatures, so the rate falls quickly." },
  cites: [{ passage: "P2", quote: "Above it the enzyme denatures and the rate falls quickly." }],
};

function envelope(text: string, title = "Enzymes"): SourceEnvelope {
  return {
    originalText: text,
    kind: "text",
    title,
    text,
    references: [],
    metadata: {},
    accessLevel: "full",
    depthCap: "light",
    limitations: [],
    fetchedAt: "2026-11-12T09:00:00.000Z",
  };
}

const chunked: NodeSource = {
  sourceId: "src-1",
  envelope: envelope(`${P1}\n\n${P2}`),
  chunks: [
    { id: "chunk-1", ord: 0, text: P1, locator: { charStart: 0, charEnd: P1.length } },
    { id: "chunk-2", ord: 1, text: P2, locator: { charStart: P1.length + 2, charEnd: P1.length + 2 + P2.length } },
  ],
};

const definition = createQuizDefinition();

describe("quiz passages", () => {
  it("cites a source without stored chunks by character range, with no chunk id", () => {
    const passages = buildPassages([{ sourceId: "raw", envelope: envelope(`${P1}\n\n${P2}`), chunks: [] }]);
    expect(passages[0]).toMatchObject({ id: expect.stringMatching(/^raw@0-\d+$/), label: "P1", sourceId: "raw", locator: { charStart: 0 } });
    expect(passages[0].chunkId).toBeUndefined();
  });

  it("keeps to the item's range and labels passages in order across sources", () => {
    const second: NodeSource = { sourceId: "src-2", envelope: envelope(P2, "Other"), chunks: [{ id: "c9", ord: 0, text: P2, locator: { charStart: 0, charEnd: P2.length } }] };
    const ranged = { ...chunked, range: { charStart: 0, charEnd: 10 } };
    expect(buildPassages([ranged, second]).map((passage) => [passage.label, passage.id])).toEqual([
      ["P1", "chunk-1"],
      ["P2", "c9"],
    ]);
  });

  it("matches quotes word for word, ignoring case, spacing and quote marks", () => {
    const [passage] = buildPassages([chunked]);
    expect(quoteInPassage("enzymes  speed up reactions", passage)).toBe(true);
    expect(quoteInPassage("Enzymes speed up all reactions", passage)).toBe(false);
    expect(quoteInPassage("", passage)).toBe(false);
  });
});

describe("quiz settings and descriptor", () => {
  it("fills defaults and reads every declared setting", () => {
    expect(parseQuizSettings(undefined)).toEqual({
      ok: true,
      settings: { questions: 0, kinds: ["choice", "worked", "order", "match", "complete", "graph", "label"], difficulty: "auto", passMark: 70, feedback: "afterEach", timeLimit: 0, layout: "" },
    });
    expect(parseQuizSettings({ questions: 12, kinds: ["worked"], difficulty: "harder", passMark: 80, feedback: "atEnd" })).toMatchObject({
      ok: true,
      settings: { questions: 12, kinds: ["worked"], difficulty: "harder", passMark: 80, feedback: "atEnd" },
    });
  });

  it("reads a time limit and the real paper's format, and refuses ones out of range", () => {
    expect(parseQuizSettings({ timeLimit: 50, layout: "  Part A: 20 multiple choice, 1 mark each. Part B: 2 worked problems, 10 marks each.  " })).toMatchObject({
      ok: true,
      settings: { timeLimit: 50, layout: "Part A: 20 multiple choice, 1 mark each. Part B: 2 worked problems, 10 marks each." },
    });
    const bad = parseQuizSettings({ timeLimit: 12.5, layout: "x".repeat(1_001) });
    expect(!bad.ok && bad.issues.map((issue) => issue.path)).toEqual(["$.timeLimit", "$.layout"]);
    expect(parseQuizSettings({ timeLimit: 301 }).ok).toBe(false);
    expect(parseQuizSettings({ timeLimit: -5 }).ok).toBe(false);
  });

  it("says a time limit and a format to follow in the item's own lines, and nothing when neither is set", () => {
    const set = parseQuizSettings({ questions: 30, timeLimit: 90, layout: "Two parts." });
    const plain = parseQuizSettings({ questions: 30 });
    if (!set.ok || !plain.ok) throw new Error("bad settings in test");
    expect(definition.describe!(set.settings)).toEqual(expect.arrayContaining(["90 minutes", "in the real paper's format"]));
    expect(definition.describe!(plain.settings).join(" ")).not.toMatch(/minutes|format/);
  });

  it("allows any kind its registry knows", () => {
    const kinds = createDefaultQuestionKinds().register({ ...choiceKind, id: "yesNo" });
    expect(parseQuizSettings({ kinds: ["yesNo"] }, kinds).ok).toBe(true);
    expect(parseQuizSettings({ kinds: ["yesNo"] }).ok).toBe(false);
  });

  it("refuses values outside what the descriptor declares", () => {
    const result = parseQuizSettings({ questions: 2.5, kinds: ["essay"], difficulty: "exam", passMark: 120, feedback: "never", mode: "x" });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.issues.map((issue) => issue.path)).toEqual(["$.mode", "$.questions", "$.kinds", "$.difficulty", "$.passMark", "$.feedback"]);
  });
});

describe("where the right option sits", () => {
  it("shuffles a worked question's choice steps too", () => {
    const question = { ...workedKind.normalize(workedQuestion), prompt: "x" } as never;
    const answers = new Set<string>();
    for (let seed = 0; seed < 20; seed += 1) {
      const arranged = workedKind.arrange!(question, seededRandom(`s${seed}`)) as { steps: Array<{ options?: string[]; answer?: number }> };
      const step = arranged.steps[0];
      expect(step.options![step.answer!]).toBe("denatures");
      answers.add(String(step.answer));
    }
    expect(answers).toEqual(new Set(["0", "1"]));
  });

  it("flags a right option that gives itself away by length, and leaves alike options alone", () => {
    const base = { id: "q1", kind: "choice", topic: "t", prompt: "p", points: 1, feedback: { correct: "c", incorrect: "i" }, cites: [] };
    const long = { ...base, options: ["It lowers the activation energy the reaction must reach, so more collisions succeed", "It is used up", "It heats the mix"], answer: 0 };
    expect(choiceKind.check(long).map((issue) => issue.code)).toEqual(["answer_stands_out"]);
    const alike = { ...base, options: ["It lowers the activation energy", "It is used up as a fuel source", "It raises the temperature a bit"], answer: 0 };
    expect(choiceKind.check(alike)).toEqual([]);
  });
});
