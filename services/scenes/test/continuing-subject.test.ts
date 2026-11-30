import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Handoff } from "../engine/language/continuity.ts";
import { planTransition } from "../engine/motion/transition-planner.ts";
import { buildScene, type SceneContext } from "../src/scene.ts";

// Two beats from a real video: each declares the same escapement program again and runs it under a new id (b2, then
// b3), with a 0.7 second pause between them. The second beat shows the same mechanism with a balance wheel added.
const fixture = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/escapement-beats.json"), "utf8"));

async function beats() {
  const folder = mkdtempSync(join(tmpdir(), "osb-continuing-"));
  try {
    let previous: Handoff | undefined;
    const built = [];
    for (const beat of fixture.beats) {
      const context: SceneContext = { title: fixture.title, idea: fixture.idea, brief: "", style: fixture.style, frame: fixture.frame, scene: beat.scene, timing: beat.timing, previous };
      const result = await buildScene(context, beat.source, folder);
      assert.equal(result.ok, true, result.problems.join("; "));
      built.push(result);
      previous = result.handoff;
    }
    return built;
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

test("the same program run again under a new id continues across the cut rather than dipping", async () => {
  const [first, second] = await beats();
  assert.ok(second!.transition);
  assert.ok(["carry", "morph", "match-cut"].includes(second!.transition!.mode), `planned ${second!.transition!.mode}`);
  assert.deepEqual(second!.transition!.anchor, ["b2", "b3"]);
  const subject = first!.handoff!.elements.find((e) => e.id === "b2")!;
  assert.equal(subject.props.program, "esc");

  // The parts inside are enough on their own, without the program's name or text.
  const strip = (h: Handoff): Handoff => ({ ...h, elements: h.elements.map((e) => { const { program: _, programSource: __, ...props } = e.props; return { ...e, props }; }) });
  const scene = { ...second!.scene!, nodes: second!.scene!.nodes.map((n) => { const { program: _, programSource: __, ...props } = n.props; return { ...n, props }; }) };
  const timing = fixture.beats[1].timing;
  const narration = { text: fixture.beats[1].scene.narration, leadingSilence: timing.words[0].start, trailingSilence: timing.seconds - timing.words.at(-1).end };
  const plain = planTransition({ previous: strip(first!.handoff!), scene, narration });
  assert.equal(plain.mode, "match-cut");
});
