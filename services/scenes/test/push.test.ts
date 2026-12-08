/** The one push a turn that ended before its video was built gets: the missing step, read from the run (src/jobs.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { pushText } from "../src/jobs.ts";
import { emptyMaking } from "../src/making.ts";
import { emptyDraft } from "../src/tools.ts";
import { openedDraft } from "./fixtures/opened.ts";

test("a refusal it never answered comes first, in its own words, named by what was refused", () => {
  const text = pushText(emptyDraft(), { tool: "plan_video", isError: true, text: "Not taken:\n- scene 1: idea is missing or empty." });
  assert.match(text, /^Your plan was refused: scene 1: idea is missing or empty\. Fix it and send it again\. Then carry on/);
  assert.match(pushText(emptyDraft(), { tool: "write_beat", beat: "s2", isError: true, text: "s2 does not build" }), /^Beat s2 was refused: s2 does not build\. Fix it/);
  assert.match(pushText(emptyDraft(), { tool: "about_video", isError: true, text: "No such style." }), /^Your about_video call was refused: No such style\. Fix/);
});

test("without a refusal: the plan owed, then the design page, then the beats missing", () => {
  assert.match(pushText(emptyDraft(), { tool: "read_passages", isError: false, text: "ok" }), /^No plan was accepted yet\. Plan the whole video with plan_video/);
  const planned = openedDraft();
  delete planned.made;
  assert.match(pushText(planned), /^Read the design page with read_skill make-a-video references\/design-from-idea\.md, then write the first beat/);
  const opened = { ...openedDraft(), made: { ...emptyMaking(), designPage: "read_skill" as const } };
  assert.match(pushText(opened), /^Still missing: there is no beat yet \(write_beat\)\./);
});
