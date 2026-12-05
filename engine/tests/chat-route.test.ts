/**
 * The chat routes (docs/api.md, "Chats") over the real repositories and
 * migrations: chats are stored and listed, a bad turn is refused, a chat
 * with no agent connected says so, and skills and commands are listed.
 * Turns themselves are in agent-chat.test.ts.
 */
import { describe, expect, it } from "vitest";
import { ABOUT_OPENSOURCEBOOK } from "../src/chat/about-opensourcebook";
import { createDefaultSkills } from "../src/chat/default-skills";
import { SkillRegistry, type ChatSkill } from "../src/chat/skills";
import { createDefaultRegistry } from "../src/studio/default-registry";
import type { FormatRegistry } from "../src/studio/registry";
import { handleRequest } from "../src/index";
import { authed, bodyOf, createTestEngine } from "./support/engine-harness";

const LIMITS = "A limit exists only when both one-sided limits agree.\n\nIf the left and right values differ, there is no limit at that point.";
const SERIES = "A geometric series converges when the ratio is smaller than one in absolute value.";

async function setup(options: { skills?: SkillRegistry; registry?: FormatRegistry } = {}) {
  const engine = createTestEngine({ ...(options.skills ? { skills: options.skills } : {}), ...(options.registry ? { registry: options.registry } : {}) });
  const call = async (path: string, method = "GET", body?: unknown) => {
    const response = await handleRequest(authed(path, { method, ...(body === undefined ? {} : { body }) }), engine.deps);
    return { status: response.status, body: await bodyOf(response) };
  };
  const project = (await call("/v1/projects", "POST", { title: "Calculus" })).body.project;
  const limits = (await call("/v1/sources", "POST", { text: LIMITS, projectId: project.id })).body.source;
  const series = (await call("/v1/sources", "POST", { text: SERIES, projectId: project.id })).body.source;
  const chat = (await call(`/v1/projects/${project.id}/chats`, "POST", {})).body.chat;
  return { engine, call, project, limits, series, chat };
}

describe("chats in a project", () => {
  it("creates, lists, opens and renames chats, and keeps the ticked sources", async () => {
    const t = await setup();
    expect(t.chat).toMatchObject({ projectId: t.project.id, messageCount: 0 });
    expect(t.chat.title).toBeUndefined();
    const named = await t.call(`/v1/projects/${t.project.id}/chats`, "POST", { title: "Exam", sources: [t.limits.id] });
    expect(named.status).toBe(201);
    expect(named.body.chat).toMatchObject({ title: "Exam", sources: [t.limits.id] });

    const listed = await t.call(`/v1/projects/${t.project.id}/chats`);
    expect(listed.body.chats).toHaveLength(2);
    const patched = await t.call(`/v1/chats/${t.chat.id}`, "PATCH", { title: "Renamed", sources: [t.series.id] });
    expect(patched.body.chat).toMatchObject({ title: "Renamed", sources: [t.series.id] });
    const cleared = await t.call(`/v1/chats/${t.chat.id}`, "PATCH", { sources: null });
    expect(cleared.body.chat.sources).toBeUndefined();
    expect((await t.call(`/v1/chats/${t.chat.id}`)).body).toEqual({ chat: cleared.body.chat, messages: [] });
  });

  it("refuses sources from elsewhere, a bad body and another owner's chat", async () => {
    const t = await setup();
    const other = (await t.call("/v1/projects", "POST", { title: "Other" })).body.project;
    const stranger = (await t.call("/v1/sources", "POST", { text: "Elsewhere.", projectId: other.id })).body.source;
    expect((await t.call(`/v1/chats/${t.chat.id}`, "PATCH", { sources: [stranger.id] })).body.error).toBe("source_not_in_project");
    expect((await t.call(`/v1/chats/${t.chat.id}/messages`, "POST", { text: "hi", sources: [stranger.id] })).body.error).toBe("source_not_in_project");
    expect((await t.call(`/v1/chats/${t.chat.id}/messages`, "POST", { text: "  " })).status).toBe(400);
    expect((await t.call(`/v1/chats/${t.chat.id}/messages`, "POST", { text: "hi", mentions: [{ id: "x" }] })).status).toBe(400);
    expect((await t.call(`/v1/chats/${t.chat.id}/messages`, "POST", { text: "hi", skill: "nothing" })).body.error).toBe("unknown_skill");
    expect((await t.call("/v1/chats/missing")).status).toBe(404);
    const foreign = await t.engine.deps.repos.sessions.create({ ownerId: "someone-else", projectId: t.project.id });
    expect((await t.call(`/v1/chats/${foreign.id}`)).status).toBe(404);
    // Nothing was stored for the refused turns.
    expect((await t.call(`/v1/chats/${t.chat.id}`)).body.messages).toEqual([]);
  });

  it("is unavailable with no agent connected, and stores nothing", async () => {
    const t = await setup();
    const sent = await t.call(`/v1/chats/${t.chat.id}/messages`, "POST", { text: "hi" });
    expect(sent.body.error).toBe("chat_unavailable");
    expect((await t.call(`/v1/chats/${t.chat.id}`)).body.messages).toEqual([]);
  });
});

describe("skills", () => {
  function echo(): ChatSkill {
    return {
      id: "echo",
      label: "echo",
      command: "echo",
      title: "Say it back",
      group: "chat",
      about: "Says the message back.",
    };
  }

  it("lists skills and their commands", async () => {
    const t = await setup({ skills: new SkillRegistry().register(echo()) });
    expect((await t.call("/v1/skills")).body).toEqual({
      skills: [{ id: "echo", label: "echo", command: "echo", about: "Says the message back." }],
      commands: [{ command: "echo", title: "Say it back", group: "chat", label: "echo", chatOnly: true, about: "Says the message back.", skill: "echo" }],
    });
  });

  it("refuses two skills with one command", () => {
    const registry = new SkillRegistry().register(echo());
    expect(() => registry.register({ ...echo(), id: "other" })).toThrow(/already taken/);
  });

  it("refuses a command with no title or no group", () => {
    const { title: _title, ...untitled } = echo();
    expect(() => new SkillRegistry().register(untitled)).toThrow(/needs a title/);
    const { group: _group, ...ungrouped } = echo();
    expect(() => new SkillRegistry().register(ungrouped)).toThrow(/needs a group/);
  });
});

describe("one name for each command", () => {
  it("every default command has one title and a group, no two share a title, listed make, plan, then chat", async () => {
    const t = await setup({ skills: createDefaultSkills(), registry: createDefaultRegistry() });
    const { commands } = (await t.call("/v1/skills")).body as { commands: Array<{ command: string; title: string; group: string; chatOnly?: boolean }> };
    expect(commands.length).toBeGreaterThan(3);
    for (const command of commands) {
      expect(command.title.trim()).not.toBe("");
      expect(["make", "plan", "chat"]).toContain(command.group);
      expect(Boolean(command.chatOnly)).toBe(command.group === "chat");
    }
    expect(new Set(commands.map((command) => command.title.toLowerCase())).size).toBe(commands.length);
    const order = commands.map((command) => ["make", "plan", "chat"].indexOf(command.group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(commands.filter((command) => command.group !== "make").map((command) => [command.command, command.title, command.group])).toEqual([
      ["plan", "Plan a whole subject", "plan"],
      ["teachback", "Explain it back", "chat"],
      ["mindmap", "Map the ideas", "chat"],
    ]);
  });

  it("a format registered in a test is a make command titled by its label, with no other change", async () => {
    const registry = createDefaultRegistry();
    const quiz = registry.require("quiz");
    registry.register({ ...quiz, descriptor: { ...quiz.descriptor, id: "riddle", label: "riddle", aliases: [], blurb: "questions told as riddles" }, engine: { ...quiz.engine, type: "riddle" } } as never);
    const t = await setup({ skills: createDefaultSkills(), registry });
    const { commands } = (await t.call("/v1/skills")).body as { commands: Array<Record<string, unknown>> };
    const riddle = commands.find((command) => command.command === "riddle");
    expect(riddle).toMatchObject({ title: "riddle", group: "make", about: "questions told as riddles", skill: "make", format: "riddle" });
    expect(commands.findIndex((command) => command.command === "riddle")).toBeLessThan(commands.findIndex((command) => command.command === "plan"));
  });
});

describe("what the chat says about Open Sourcebook", () => {
  it("says what of Open Sourcebook reaches the web, as the README's Privacy section does", () => {
    // The video agent searches the web and link sources are fetched, so "Open Sourcebook does not search the web" would be false.
    expect(ABOUT_OPENSOURCEBOOK).not.toMatch(/does not search the web/);
    expect(ABOUT_OPENSOURCEBOOK).toMatch(/chat itself does not browse the web/);
    expect(ABOUT_OPENSOURCEBOOK).toMatch(/link source/);
    expect(ABOUT_OPENSOURCEBOOK).toMatch(/making a video may search the web/);
  });
});
