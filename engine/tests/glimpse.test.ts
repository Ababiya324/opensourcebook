import { describe, expect, it } from "vitest";
import { flashcardsGlimpse } from "../src/engines/flashcards/definition";
import { quizGlimpse } from "../src/engines/quiz/definition";
import { strongMomentMs, videoGlimpse } from "../src/engines/video/definition";
import { plainLine } from "../src/studio/glimpse";

describe("glimpses", () => {
  it("a set of flashcards shows the first words its first card's front says, marks dropped and gaps hidden", () => {
    const set = { cards: [{ id: "c1", kind: "recall", front: [{ type: "kicker", text: "START" }, { type: "heading", text: "Why **pivots** decide `Ax = b`" }], back: [{ type: "text", text: "..." }], cites: [] }] };
    expect(flashcardsGlimpse(set as never)).toEqual({ text: "Why pivots decide Ax = b" });
    const cloze = { cards: [{ id: "c1", kind: "cloze", front: [{ type: "cloze", text: "Water boils at [[100 °C]] at sea level" }], cites: [] }] };
    expect(flashcardsGlimpse(cloze as never)).toEqual({ text: "Water boils at … at sea level" });
    expect(flashcardsGlimpse({ cards: [] } as never)).toBeUndefined();
    expect(flashcardsGlimpse({} as never)).toBeUndefined();
  });

  it("a quiz shows its first question", () => {
    expect(quizGlimpse({ questions: [{ prompt: "What does glycolysis make?" }] } as never)).toEqual({ text: "What does glycolysis make?" });
    expect(quizGlimpse({ questions: [] } as never)).toBeUndefined();
  });

  it("a video shows its idea and offers its file for a frame", () => {
    expect(videoGlimpse({ idea: "The gradient drives ATP synthase.", render: { url: "/v1/assets/v.mp4" } } as never)).toEqual({
      text: "The gradient drives ATP synthase.",
      media: { kind: "video", url: "/v1/assets/v.mp4" },
    });
    expect(videoGlimpse({ idea: "Not made yet." } as never)).toEqual({ text: "Not made yet." });
  });

  it("a video's frame is the end of its longest inner scene, drawn in full, never its start or end card", () => {
    const scenes = [
      { id: "s1", startMs: 0, endMs: 20_000 },
      { id: "s2", startMs: 20_000, endMs: 30_000 },
      { id: "s3", startMs: 30_000, endMs: 45_000 },
      { id: "s4", startMs: 45_000, endMs: 70_000 },
    ];
    expect(strongMomentMs({ scenes, durationMs: 76_000 })).toBe(44_500);
    expect(videoGlimpse({ idea: "x", render: { url: "/v1/assets/v.mp4", scenes, durationMs: 76_000 } } as never)?.media).toEqual({
      kind: "video",
      url: "/v1/assets/v.mp4",
      atMs: 44_500,
    });
    // Two scenes or one: the longer, still before it ends; a short scene keeps most of itself.
    expect(strongMomentMs({ scenes: scenes.slice(0, 2), durationMs: 32_000 })).toBe(19_500);
    expect(strongMomentMs({ scenes: [{ id: "a", startMs: 0, endMs: 1_200 }], durationMs: 3_000 })).toBe(900);
    expect(strongMomentMs({ scenes: [], durationMs: 3_000 })).toBeUndefined();
    expect(strongMomentMs(undefined)).toBeUndefined();
  });

  it("a long line is cut at a word", () => {
    const line = plainLine("word ".repeat(60), 40)!;
    expect(line.length).toBeLessThanOrEqual(40);
    expect(line.endsWith("word…")).toBe(true);
    expect(plainLine("  ")).toBeUndefined();
  });
});
