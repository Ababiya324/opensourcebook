/**
 * Checking that a cited quote supports the sentence it sits on (chat/cite-support.ts), over the real routes,
 * repositories and migrations: a finished reply's cites go to a fresh turn of the person's agent with no tools and no
 * sight of the chat, its verdicts land on the cites, an unreadable verdict is `unjudged`, a failed turn leaves the
 * reply as it was and says so, and with the setting off no turn is started after a reply.
 */
import { describe, expect, it, vi } from "vitest";
import type { WorkEnd, WorkSpec } from "../src/chat/agent/work";
import { CHECKER_SYSTEM_PROMPT, checkerPrompt, citedSentences, neighbours, readVerdicts } from "../src/chat/cite-support";
import { createDefaultSkills } from "../src/chat/default-skills";
import { handleRequest } from "../src/index";
import { createDefaultRegistry } from "../src/studio/default-registry";
import type { FetchLike } from "../src/types";
import { authed, bodyOf, createTestEngine } from "./support/engine-harness";

const LIMITS = "A limit exists only when both one-sided limits agree. If the left and right values differ, there is no limit at that point.";
const SERIES = "A geometric series converges when the ratio is smaller than one in absolute value.";

interface Started {
  turnId: string;
  callback: { url: string; token: string };
}

/** The person's agent for the checker's turn: records each turn and ends it as `answer` says. */
function fakeWork(answer: (spec: WorkSpec<unknown>) => Promise<Omit<WorkEnd, "durationMs">>) {
  const specs: WorkSpec<unknown>[] = [];
  return {
    specs,
    run: async <Work>(spec: WorkSpec<Work>): Promise<WorkEnd> => {
      specs.push(spec as WorkSpec<unknown>);
      return { durationMs: 1200, ...(await answer(spec as WorkSpec<unknown>)) };
    },
  };
}

async function setup(work = fakeWork(async () => ({ outcome: "done", text: "" }))) {
  const started: Started[] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/status") return Response.json({ agent: "claude", agents: [{ id: "claude", label: "Claude Code", installed: true, signedIn: true }] });
    if (url.pathname === "/turns") {
      started.push(JSON.parse(String(init?.body)) as Started);
      return Response.json({}, { status: 202 });
    }
    return Response.json({ ok: true });
  };
  const engine = createTestEngine({ agent: { fetch }, skills: createDefaultSkills(), registry: createDefaultRegistry() });
  engine.deps.work = work;
  const call = async (path: string, method = "GET", body?: unknown) => {
    const response = await handleRequest(authed(path, { method, ...(body === undefined ? {} : { body }) }), engine.deps, engine.ctx);
    return { status: response.status, body: await bodyOf(response) };
  };
  const back = async (turn: Started, what: "tools" | "draft" | "finish", body: unknown) => {
    const response = await handleRequest(
      new Request(`${turn.callback.url}/${what}`, { method: "POST", headers: { authorization: `Bearer ${turn.callback.token}`, "content-type": "application/json" }, body: JSON.stringify(body) }),
      engine.deps,
      engine.ctx,
    );
    return { status: response.status, body: await bodyOf(response) };
  };
  const project = (await call("/v1/projects", "POST", { title: "Calculus" })).body.project;
  await call("/v1/sources", "POST", { text: LIMITS, projectId: project.id });
  await call("/v1/sources", "POST", { text: SERIES, projectId: project.id });
  const chat = (await call(`/v1/projects/${project.id}/chats`, "POST", {})).body.chat;

  /** Starts a turn and searches, as the agent does before it replies: the turn and the passage labels. */
  const begin = async () => {
    await call(`/v1/chats/${chat.id}/messages`, "POST", { text: "When does a limit exist?" });
    const turn = started.at(-1)!;
    const limits = /^\[(S\d)#1/.exec((await back(turn, "tools", { name: "search_passages", arguments: { query: "one-sided limits agree" } })).body.text)![1];
    const series = /^\[(S\d)#1/.exec((await back(turn, "tools", { name: "search_passages", arguments: { query: "geometric series converges" } })).body.text)![1];
    return { turn, limits: limits!, series: series! };
  };
  /** The reply's blocks: three cites, the last on a sentence its passage does not back; `last` replaces that one. */
  const blocks = (limits: string, series: string, last = { text: "Every series converges.", quote: "A geometric series converges" }) => [
    { kind: "paragraph", text: "A limit exists only when both one-sided limits agree.", cites: [{ passage: `${limits}#1`, quote: "both one-sided limits agree" }] },
    {
      kind: "bullets",
      items: [
        { text: "Values that differ on each side mean there is no limit, and the function is undefined there.", cites: [{ passage: `${limits}#1`, quote: "there is no limit at that point" }] },
        { text: last.text, cites: [{ passage: `${series}#1`, quote: last.quote }] },
      ],
    },
  ];
  const send = (turn: Started, list: unknown[]) => back(turn, "tools", { name: "reply", arguments: { blocks: list, covered: true } });
  /** A reply of the person's agent with three cites, written and left running or finished. */
  const reply = async (finish = true) => {
    const { turn, limits, series } = await begin();
    const written = await send(turn, blocks(limits, series));
    expect(written.body.isError).toBe(false);
    if (finish) await back(turn, "finish", { outcome: "done" });
    const messages = (await call(`/v1/chats/${chat.id}`)).body.messages;
    return messages.at(-1);
  };
  return { engine, call, back, chat, reply, begin, blocks, send, work, started };
}

const VERDICTS = JSON.stringify({
  verdicts: [
    { item: 1, verdict: "supports", reason: "The passage says exactly this." },
    { item: 2, verdict: "partly", reason: "It says there is no limit,\n but not that the function is undefined." },
    { item: 3, verdict: "not", reason: "It says only geometric series with a small ratio converge." },
  ],
});

describe("checking that a cited quote supports its sentence", () => {
  it("reads the three verdicts and keeps them on the reply's cites, from a turn with no tools and no sight of the chat", async () => {
    const t = await setup(fakeWork(async () => ({ outcome: "done", text: `Here you go:\n\`\`\`json\n${VERDICTS}\n\`\`\`` })));
    const before = await t.reply();
    expect(before.cites).toHaveLength(3);

    const asked = await t.call(`/v1/chats/${t.chat.id}/messages/${before.id}/check-cites`, "POST");
    expect(asked.status).toBe(202);
    expect(asked.body.message.citeCheck).toMatchObject({ state: "running" });
    await t.engine.settle();

    const [spec] = t.work.specs;
    expect(spec!.tools).toEqual([]);
    expect(spec!.prompt).toContain("Sentence: Values that differ on each side mean there is no limit, and the function is undefined there.");
    expect(spec!.prompt).toContain("Quote: If the left and right values differ, there is no limit at that point.");
    expect(spec!.prompt).toContain(`Passage:\n${LIMITS}`);
    expect(spec!.prompt).not.toContain("When does a limit exist?");
    expect(spec!.target).toEqual({ type: "cite-check", id: before.id });

    const after = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(after.citeCheck).toMatchObject({ state: "done" });
    expect(after.cites.map((cite: { support?: unknown }) => cite.support)).toEqual([
      { verdict: "supports", reason: "The passage says exactly this." },
      { verdict: "partly", reason: "It says there is no limit, but not that the function is undefined." },
      { verdict: "not", reason: "It says only geometric series with a small ratio converge." },
    ]);
    // Nothing is rewritten or taken out.
    expect(after.pieces).toEqual(before.pieces);
    expect(after.text).toBe(before.text);
  });

  it("marks an item whose verdict can't be read as unjudged", async () => {
    const partial = JSON.stringify({ verdicts: [{ item: 1, verdict: "supports" }, { item: 2, verdict: "maybe", reason: "Hard to say." }] });
    const t = await setup(fakeWork(async () => ({ outcome: "done", text: partial })));
    const before = await t.reply();
    await t.call(`/v1/chats/${t.chat.id}/messages/${before.id}/check-cites`, "POST");
    await t.engine.settle();
    const after = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(after.cites.map((cite: { support?: unknown }) => cite.support)).toEqual([{ verdict: "supports" }, { verdict: "unjudged" }, { verdict: "unjudged" }]);

    expect(readVerdicts("They all look fine to me.", 2)).toEqual([{ verdict: "unjudged" }, { verdict: "unjudged" }]);
    expect(readVerdicts(undefined, 1)).toEqual([{ verdict: "unjudged" }]);
  });

  it("leaves the reply untouched and says the check failed when the checker's turn fails, and it can be tried again", async () => {
    let fail = true;
    const t = await setup(fakeWork(async () => (fail ? { outcome: "failed", problem: "agentLimit" } : { outcome: "done", text: VERDICTS })));
    const before = await t.reply();
    await t.call(`/v1/chats/${t.chat.id}/messages/${before.id}/check-cites`, "POST");
    await t.engine.settle();
    const failed = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(failed.citeCheck).toMatchObject({ state: "failed", problem: "agentLimit" });
    expect(failed.cites).toEqual(before.cites);
    expect(failed.pieces).toEqual(before.pieces);

    fail = false;
    expect((await t.call(`/v1/chats/${t.chat.id}/messages/${before.id}/check-cites`, "POST")).status).toBe(202);
    await t.engine.settle();
    const again = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(again.citeCheck).toMatchObject({ state: "done" });
    expect(again.cites[2].support).toMatchObject({ verdict: "not" });
  });

  it("says the check failed when the checker can't be started at all", async () => {
    const t = await setup(fakeWork(async () => Promise.reject(new Error("connector gone"))));
    const before = await t.reply();
    await t.call(`/v1/chats/${t.chat.id}/messages/${before.id}/check-cites`, "POST");
    await t.engine.settle();
    const after = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(after.citeCheck).toMatchObject({ state: "failed" });
    expect(after.cites).toEqual(before.cites);
  });

  it("refuses a reply still being written, one already being checked, and one with nothing to check", async () => {
    let release: () => void = () => undefined;
    const t = await setup(fakeWork(() => new Promise((resolve) => (release = () => resolve({ outcome: "done", text: VERDICTS })))));
    const running = await t.reply(false);
    expect((await t.call(`/v1/chats/${t.chat.id}/messages/${running.id}/check-cites`, "POST")).body.error).toBe("reply_running");
    await t.back(t.started.at(-1)!, "finish", { outcome: "done" });
    expect((await t.call(`/v1/chats/${t.chat.id}/messages/${running.id}/check-cites`, "POST")).status).toBe(202);
    expect((await t.call(`/v1/chats/${t.chat.id}/messages/${running.id}/check-cites`, "POST")).body.error).toBe("check_running");
    release();
    await t.engine.settle();
    const mine = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.find((message: { role: string }) => message.role === "user");
    expect((await t.call(`/v1/chats/${t.chat.id}/messages/${mine.id}/check-cites`, "POST")).status).toBe(404);
  });

  it("starts no turn before or after a reply while the setting is off", async () => {
    const t = await setup(fakeWork(async () => ({ outcome: "done", text: VERDICTS })));
    expect((await t.call("/v1/cite-checking")).body).toEqual({ everyAnswer: false });
    const first = await t.reply();
    await t.engine.settle();
    expect(t.work.specs).toHaveLength(0);
    expect(first.citeCheck).toBeUndefined();
    expect((await t.call("/v1/cite-checking", "PUT", { everyAnswer: "yes" })).status).toBe(400);
  });
});

describe("with the setting on, the cites are checked before the reply is shown", () => {
  async function on(answer: Parameters<typeof fakeWork>[0]) {
    const t = await setup(fakeWork(answer));
    expect((await t.call("/v1/cite-checking", "PUT", { everyAnswer: true })).body).toEqual({ everyAnswer: true });
    return t;
  }

  it("sends weak cites back exactly once, with the reasons and to keep a line that is right, and keeps the fixed reply, saying how many were fixed", async () => {
    const t = await on(async () => ({ outcome: "done", text: VERDICTS }));
    const { turn, limits, series } = await t.begin();
    const first = await t.send(turn, t.blocks(limits, series));
    expect(first.body.isError).toBe(true);
    expect(first.body.text).toContain('"If the left and right values differ, there is no limit at that point." only partly supports');
    expect(first.body.text).toContain("It says only geometric series with a small ratio converge.");
    expect(first.body.text).toContain("keep the sentence and its cite exactly as they are: never weaken or drop a correct claim to clear a flag");
    // Nothing is shown while it is sent back.
    expect((await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1).pieces).toEqual([]);
    // The agent fixes the series line and keeps the other flagged one.
    const fixed = t.blocks(limits, series, { text: "A geometric series converges when its ratio is smaller than one.", quote: "A geometric series converges when the ratio is smaller than one" });
    const second = await t.send(turn, fixed);
    expect(second.body.isError).toBe(false);
    await t.back(turn, "finish", { outcome: "done" });
    await t.engine.settle();
    expect(t.work.specs).toHaveLength(1);
    const shown = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(shown.pieces[1].items[1].text).toBe("A geometric series converges when its ratio is smaller than one.");
    expect(shown.citeCheck).toMatchObject({ state: "done", fixed: 1 });
    expect(shown.cites.map((cite: { support?: unknown }) => cite.support)).toEqual([
      { verdict: "supports", reason: "The passage says exactly this." },
      { verdict: "partly", reason: "It says there is no limit, but not that the function is undefined." },
      undefined,
    ]);
  });

  it("never shows the reply while it is written or checked: it appears once, after the check", async () => {
    let release: () => void = () => undefined;
    const t = await on(() => new Promise((resolve) => (release = () => resolve({ outcome: "done", text: JSON.stringify({ verdicts: [{ item: 1, verdict: "supports" }, { item: 2, verdict: "supports" }, { item: 3, verdict: "supports" }] }) }))));
    const { turn, limits, series } = await t.begin();
    const written = JSON.stringify({ blocks: t.blocks(limits, series) }).slice(0, 160);
    expect((await t.back(turn, "draft", { tool: "reply", input: written, calls: 2 })).status).toBe(200);
    const drafting = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(drafting.state).toBe("running");
    expect(drafting.pieces).toEqual([]);
    const sending = t.send(turn, t.blocks(limits, series));
    // While the check runs: the steps only, ending with the check.
    await vi.waitFor(() => expect(t.work.specs).toHaveLength(1));
    const checking = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(checking.pieces).toEqual([]);
    expect(checking.steps.at(-1)).toMatchObject({ tool: "check_cites", state: "running" });
    release();
    expect((await sending).body.isError).toBe(false);
    const shown = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(shown.pieces).toHaveLength(2);
  });

  it("never sends back twice: a reply sent again unchanged is shown with its marks", async () => {
    const t = await on(async () => ({ outcome: "done", text: VERDICTS }));
    const { turn, limits, series } = await t.begin();
    expect((await t.send(turn, t.blocks(limits, series))).body.isError).toBe(true);
    expect((await t.send(turn, t.blocks(limits, series))).body.isError).toBe(false);
    await t.back(turn, "finish", { outcome: "done" });
    await t.engine.settle();
    expect(t.work.specs).toHaveLength(1);
    const shown = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(shown.citeCheck).toMatchObject({ state: "done" });
    expect(shown.citeCheck.fixed).toBeUndefined();
    expect(shown.cites[2].support).toMatchObject({ verdict: "not" });
  });

  it("shows the reply as it is, saying the check failed, when the checker's turn fails", async () => {
    const t = await on(async () => ({ outcome: "failed", problem: "timedOut" }));
    const { turn, limits, series } = await t.begin();
    const sent = await t.send(turn, t.blocks(limits, series));
    expect(sent.body.isError).toBe(false);
    await t.back(turn, "finish", { outcome: "done" });
    await t.engine.settle();
    const shown = (await t.call(`/v1/chats/${t.chat.id}`)).body.messages.at(-1);
    expect(shown.pieces[1].items[1].text).toBe("Every series converges.");
    expect(shown.citeCheck).toMatchObject({ state: "failed", problem: "timedOut" });
    expect(shown.cites.every((cite: { support?: unknown }) => cite.support === undefined)).toBe(true);
    // No second check after the reply is done.
    expect(t.work.specs).toHaveLength(1);
  });

  it("shows the reply as it is when every cite supports its sentence, and starts no check after it", async () => {
    const t = await on(async () => ({ outcome: "done", text: JSON.stringify({ verdicts: [{ item: 1, verdict: "supports" }, { item: 2, verdict: "supports" }, { item: 3, verdict: "supports" }] }) }));
    const checked = await t.reply();
    await t.engine.settle();
    expect(t.work.specs).toHaveLength(1);
    expect(checked.citeCheck).toMatchObject({ state: "done" });
    expect(checked.cites[0].support).toEqual({ verdict: "supports" });
  });
});

describe("the checker's verdicts and what it reads", () => {
  it("reads an unsure verdict, or a flag with no concrete reason, as supported", () => {
    const text = JSON.stringify({ verdicts: [{ item: 1, verdict: "unsure" }, { item: 2, verdict: "not" }, { item: 3, verdict: "partly", reason: "unclear" }, { item: 4, verdict: "not", reason: "It never says the ratio." }] });
    expect(readVerdicts(text, 4)).toEqual([{ verdict: "supports" }, { verdict: "supports" }, { verdict: "supports" }, { verdict: "not", reason: "It never says the ratio." }]);
  });

  it("shows the passage with the text just before and after it, labelled as context", () => {
    expect(neighbours(["one", "two", "three"], 1)).toEqual({ before: "one", after: "three" });
    expect(neighbours(["one", "two"], 0)).toEqual({ after: "two" });
    const prompt = checkerPrompt([{ sentence: "S", quote: "Q", passage: "two", before: "one", after: "three" }]);
    expect(prompt).toContain("Passage:\ntwo\nSurrounding text, just before the passage (context only):\none\nSurrounding text, just after the passage (context only):\nthree");
    expect(CHECKER_SYSTEM_PROMPT).toContain('When you are unsure, answer "supports"');
  });

  it("tells the checker that what the sources leave out, and framing words, are not claims to check", () => {
    // From a real wrong flag: the cited part was supported, the flag was about what the sources lack.
    const sentence = "The sources do not explain how a lunar eclipse happens in any detail. They say only that the Earth's shadow reaches the Moon in lunar eclipses at full moon.";
    const prompt = checkerPrompt([{ sentence, quote: "the Earth's shadow reaches the Moon", passage: "In lunar eclipses at full moon, the Earth's shadow reaches the Moon." }]);
    expect(prompt).toContain(`Sentence: ${sentence}`);
    expect(CHECKER_SYSTEM_PROMPT).toContain("A statement about what the sources do not cover, do not say, or only touch on is not a claim to check against the passage");
    expect(CHECKER_SYSTEM_PROMPT).toContain('"according to your notes"');
    expect(CHECKER_SYSTEM_PROMPT).toContain('A sentence like "The sources do not explain X in detail; they say only that Y" is "supports" when the passage says Y.');
  });
});

describe("the sentence a cite sits on", () => {
  it("is the list item, row or idea it ends, or the words a link to it sits in; the first place wins", () => {
    const sentences = citedSentences([
      { kind: "text", text: "Limits need [both sides](cite:3) to agree.", cites: [0] },
      { kind: "list", text: "- One\n- Two", items: [{ text: "One", cites: [1] }, { text: "Two", cites: [0] }], cites: [2] },
      { kind: "table", header: ["a", "b"], rows: [{ cells: ["x", "y"], cites: [4] }], text: "", cites: [] },
      { kind: "text", text: "Your agent couldn't finish this reply.", cites: [5], failure: true },
    ]);
    expect(Object.fromEntries(sentences)).toEqual({ 0: "Limits need both sides to agree.", 1: "One", 2: "- One\n- Two", 3: "Limits need both sides to agree.", 4: "x | y" });
  });
});
