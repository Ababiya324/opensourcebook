/**
 * What the planner is told about settings and links, read from the format
 * descriptors and the edge kind registry.
 */
import { describe, expect, it } from "vitest";
import { catalog } from "../src/chat/planning/prompts";
import { createDefaultEdgeKinds } from "../src/studio/edge-kinds";
import { createDefaultConditions } from "../src/studio/conditions";
import { createDefaultRegistry } from "../src/studio/default-registry";

describe("what the planner is told about settings", () => {
  it("names each option by the value it writes, with what picking it does, read from the descriptors", () => {
    const text = catalog(createDefaultRegistry(), createDefaultConditions());
    expect(text).toContain("cards: number from 0 to 200 (How many cards the set has, which is how far it goes");
    expect(text).toContain("kinds (Which kinds of card it may use; the maker picks among them for each thing to remember.): a list of at least 1 of recall (");
    expect(text).toContain("kinds (Which kinds of question it may use.): a list of at least 1 of choice (Pick the one right answer from a few options.) | worked (");
    expect(text).toContain("feedback: one of afterEach (");
    // "Save only" makes nothing, so it is not offered.
    expect(text).not.toContain("saveOnly (");
  });

  it("lists the kinds of link between items from the edge kind registry, including one just registered", () => {
    const kinds = createDefaultEdgeKinds();
    const text = catalog(createDefaultRegistry(), createDefaultConditions(), kinds);
    for (const kind of kinds.list()) expect(text).toContain(`- ${kind.id}: ${kind.about}`);
    kinds.register({ id: "recaps", label: "Recaps", about: "Goes over what the earlier item made, briefly.", reads: "input" });
    expect(catalog(createDefaultRegistry(), createDefaultConditions(), kinds)).toContain("- recaps: Goes over what the earlier item made, briefly.");
  });
});
