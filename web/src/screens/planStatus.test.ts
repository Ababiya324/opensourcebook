import { describe, expect, test } from "vitest";
import type { Item, ItemStatus, PlanStatus, PlanView } from "../api/types";
import { itemStatusText, makingNow, planStatusText } from "./planStatus";

const now = Date.parse("2026-01-01T12:00:00Z");
const formats = [{ id: "video", label: "video", colorSlot: 1, icon: "play" }];

function item(id: string, extra: Partial<Item> = {}): Item {
  return { id, level: 1, ord: 0, type: "video", title: id, settings: {}, enabled: true, status: "pending", sources: [], done: false, ...extra };
}

function view(id: string, status: PlanStatus, items: Item[]): PlanView {
  return {
    plan: { id, projectId: "x", version: 1, status, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" },
    stages: [],
    items,
    edges: [],
    counts: { total: items.length, done: 0 },
    estimateUsd: 0,
    issues: [],
  } as unknown as PlanView;
}

function job(extra: Partial<NonNullable<Item["job"]>> = {}): NonNullable<Item["job"]> {
  return { id: "j", status: "running", stage: "writing", progress: 0.5, attempt: 1, ...extra };
}

describe("makingNow", () => {
  test("the running item comes before a queued one", () => {
    const plan = view("p", "running", [item("q", { status: "queued" }), item("r", { status: "running" })]);
    expect(makingNow([plan], formats, now)).toEqual({ planId: "p", what: "video", waiting: false });
  });

  test("a queued item alone is shown as waiting", () => {
    const plan = view("p", "running", [item("q", { status: "queued" })]);
    expect(makingNow([plan], formats, now)).toEqual({ planId: "p", what: "video", waiting: true });
  });

  test("a turned-off item is skipped", () => {
    const plan = view("p", "running", [
      item("off", { status: "running", enabled: false, type: "quiz" }),
      item("on", { status: "queued" }),
    ]);
    expect(makingNow([plan], formats, now)).toEqual({ planId: "p", what: "video", waiting: true });
  });

  test("a type no descriptor knows keeps its own word", () => {
    const plan = view("p", "running", [item("r", { status: "running", type: "quiz" })]);
    expect(makingNow([plan], formats, now)?.what).toBe("quiz");
  });

  test("only plans that are running count", () => {
    const done = view("d", "done", [item("r", { status: "running" })]);
    expect(makingNow([done], formats, now)).toBeUndefined();
    expect(makingNow([], formats, now)).toBeUndefined();
  });

  test("minutes are shown when the maker gave an end time, rounded up", () => {
    const doneBy = new Date(now + 4 * 60_000 + 1).toISOString();
    const plan = view("p", "running", [item("r", { status: "running", job: job({ doneBy }) })]);
    expect(makingNow([plan], formats, now)?.minutes).toBe(5);
  });

  test("minutes are never below 1, even past the end time", () => {
    const doneBy = new Date(now - 10 * 60_000).toISOString();
    const plan = view("p", "running", [item("r", { status: "running", job: job({ doneBy }) })]);
    expect(makingNow([plan], formats, now)?.minutes).toBe(1);
  });

  test("no minutes without an end time, when the time left is unknown, or while queued", () => {
    const doneBy = new Date(now + 10 * 60_000).toISOString();
    const noEnd = view("p", "running", [item("r", { status: "running", job: job() })]);
    const unknown = view("p", "running", [item("r", { status: "running", job: job({ doneBy, leftUnknown: true }) })]);
    const queued = view("p", "running", [item("q", { status: "queued", job: job({ doneBy }) })]);
    for (const plan of [noEnd, unknown, queued]) expect(makingNow([plan], formats, now)).not.toHaveProperty("minutes");
  });

  test("a running plan with no item still says it is waiting", () => {
    const plan = view("p", "running", [item("a", { status: "done" }), item("b", { status: "queued", enabled: false })]);
    expect(makingNow([plan], formats, now)).toEqual({ planId: "p", waiting: true });
  });

  test("a later running plan with an item wins over an earlier one with none", () => {
    const empty = view("p1", "running", []);
    const busy = view("p2", "running", [item("r", { status: "running" })]);
    expect(makingNow([empty, busy], formats, now)).toEqual({ planId: "p2", what: "video", waiting: false });
  });
});

const tones = ["run", "done", "fail", "idle"];

describe("planStatusText", () => {
  const all: PlanStatus[] = ["draft", "approved", "running", "done", "failed", "cancelled", "discarded"];

  test.each(all)("%s has a word and a tone", (status) => {
    const { text, tone } = planStatusText(status);
    expect(text).not.toBe("");
    expect(text).not.toBe(status);
    expect(tones).toContain(tone);
  });

  test("an unknown status falls back to itself with the idle tone", () => {
    expect(planStatusText("paused" as PlanStatus)).toEqual({ text: "paused", tone: "idle" });
  });
});

describe("itemStatusText", () => {
  const all: ItemStatus[] = ["pending", "queued", "running", "done", "failed", "skipped", "cancelled"];

  test.each(all)("%s has a word and a tone", (status) => {
    const { text, tone } = itemStatusText(status);
    expect(text).not.toBe("");
    expect(text).not.toBe(status);
    expect(tones).toContain(tone);
  });

  test("an unknown status falls back to itself with the idle tone", () => {
    expect(itemStatusText("paused" as ItemStatus)).toEqual({ text: "paused", tone: "idle" });
  });
});
