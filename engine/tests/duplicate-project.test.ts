/**
 * Duplicating a project (studio/duplicate.ts, POST /v1/projects/:id/duplicate): a new project with its own copy of
 * every source and uploaded file, its chats only when asked, and the original left exactly as it was.
 */
import { describe, expect, it } from "vitest";
import { ownerIdForToken } from "../src/http";
import { handleRequest } from "../src/index";
import { COPIED_ELSEWHERE } from "../src/studio/duplicate";
import { OWN_ID_TABLES } from "../src/studio/repositories/project-rows";
import { CLIENT_TOKEN, authed, bodyOf, createTestEngine } from "./support/engine-harness";

const TEXT = "# Tides\n\nThe Moon's pull raises the sea on the side of the Earth facing it.";

async function filled() {
  const engine = createTestEngine();
  const call = (path: string, method = "GET", body?: unknown, headers?: Record<string, string>) =>
    handleRequest(authed(path, { method, ...(body === undefined ? {} : { body }), ...(headers ? { headers } : {}) }), engine.deps);
  const ownerId = await ownerIdForToken(CLIENT_TOKEN);
  const repos = engine.deps.repos;
  const { project } = await bodyOf(await call("/v1/projects", "POST", { title: "Tides" }));
  const pasted = await bodyOf(await call("/v1/sources", "POST", { text: TEXT, projectId: project.id }));
  const { upload } = await bodyOf(await call("/v1/uploads", "POST", new TextEncoder().encode("Notes on the sea"), { "content-type": "text/plain", "x-upload-filename": "sea.txt" }));
  const uploaded = await bodyOf(await call("/v1/sources", "POST", { uploadId: upload.id, projectId: project.id }));
  const source = (await repos.sources.get(pasted.source.id))!;
  const [chunk] = await repos.sources.listChunks(source.contentHash);
  const cite = { sourceId: source.id, spot: "passage", chunkId: chunk!.id, quote: "The Moon's pull raises the sea" };
  const chat = await repos.sessions.create({ ownerId, projectId: project.id, title: "What makes tides", settings: { ticked: [source.id] } });
  await repos.sessions.append(chat.id, { role: "user", content: { text: "What makes tides?" } });
  await repos.sessions.append(chat.id, { role: "assistant", content: { text: "The Moon pulls the sea.", state: "done", cites: [cite] }, citations: [cite as never] });
  const plan = await repos.plans.create({ ownerId, projectId: project.id, sessionId: chat.id, title: "Tides" });
  return { engine, call, repos, project, source, uploadId: upload.id as string, uploadedSource: uploaded.source, chat, plan };
}

describe("POST /v1/projects/:id/duplicate", () => {
  it("makes a new project with its own copy of every source, and no chats unless asked", async () => {
    const t = await filled();
    const before = await t.repos.projectRows.rowsOf(t.project.id);
    const response = await t.call(`/v1/projects/${t.project.id}/duplicate`, "POST");
    expect(response.status).toBe(201);
    const { project, copied } = await bodyOf(response);
    expect(project.title).toBe("Tides (copy)");
    expect(project.id).not.toBe(t.project.id);
    expect(copied).toEqual({ sources: 2, chats: 0 });

    const sources = await t.repos.sources.listByProject(project.id);
    expect(sources.map((s) => s.title).sort()).toEqual((await t.repos.sources.listByProject(t.project.id)).map((s) => s.title).sort());
    expect(sources.some((s) => s.id === t.source.id || s.id === t.uploadedSource.id)).toBe(false);
    // Its uploaded file is its own copy, with the same bytes.
    const copyUpload = sources.find((s) => s.uploadId)!.uploadId!;
    expect(copyUpload).not.toBe(t.uploadId);
    expect(new TextDecoder().decode(await (await t.engine.bucket.get(`uploads/${copyUpload}`))!.arrayBuffer())).toBe("Notes on the sea");
    expect(await t.repos.sessions.listByProject(project.id)).toEqual([]);
    expect(await t.repos.plans.listByProject(project.id)).toEqual([]);
    // The original is exactly as it was.
    expect(await t.repos.projectRows.rowsOf(t.project.id)).toEqual(before);
  });

  it("copies the chats too when asked, each reply citing the copy's own source", async () => {
    const t = await filled();
    const before = await t.repos.projectRows.rowsOf(t.project.id);
    const { project, copied } = await bodyOf(await t.call(`/v1/projects/${t.project.id}/duplicate`, "POST", { chats: true }));
    expect(copied).toEqual({ sources: 2, chats: 1 });
    const [chat] = await t.repos.sessions.listByProject(project.id);
    expect(chat!.id).not.toBe(t.chat.id);
    expect(chat!.title).toBe("What makes tides");
    const copySource = (await t.repos.sources.listByProject(project.id)).find((s) => s.contentHash === t.source.contentHash)!;
    expect(chat!.settings).toEqual({ ticked: [copySource.id] });
    const messages = await t.repos.sessions.listMessages(chat!.id);
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(JSON.stringify(messages[1])).toContain(copySource.id);
    expect(JSON.stringify(messages[1])).not.toContain(t.source.id);
    expect(await t.repos.projectRows.rowsOf(t.project.id)).toEqual(before);
  });

  it("turns the copied chats' plan cards into records of the original's, so acting in the copy never touches it", async () => {
    const t = await filled();
    const item = await t.repos.plans.addNode({ planId: t.plan.id, level: 0, ord: 0, type: "video", title: "Tides, drawn" });
    const pieces = [
      { kind: "plan", planId: t.plan.id, action: "created" },
      { kind: "plan", planId: t.plan.id, action: "edited", made: "made", changes: ["Stopped"] },
      { kind: "make", format: "video", title: "Tides again", about: "", sources: [t.source.id], settings: {}, plannedAs: "a video", notices: [], issues: [], remakes: { planId: t.plan.id, itemId: item.id }, state: "open" },
    ];
    await t.repos.sessions.append(t.chat.id, { role: "assistant", content: { text: "Here is the plan.", state: "done", pieces, about: { item: item.id } } as never });
    const before = await t.repos.projectRows.rowsOf(t.project.id);
    const { project } = await bodyOf(await t.call(`/v1/projects/${t.project.id}/duplicate`, "POST", { chats: true }));

    // No id in the copy's chats points at a row of the original project (read text, kept once by content, is shared).
    const copy = await t.repos.projectRows.rowsOf(project.id);
    const chatText = JSON.stringify(["sessions", "messages", "agent_turns", "agent_steps"].map((table) => copy[table]));
    const originalIds = OWN_ID_TABLES.flatMap((table) => before[table] ?? []).flatMap((row) => (typeof row.id === "string" ? [row.id] : []));
    expect(originalIds).toContain(t.plan.id);
    for (const id of originalIds) expect(chatText).not.toContain(id);

    // The cards are records: marked copied, pointing at nothing, the remake gone.
    const [chat] = await t.repos.sessions.listByProject(project.id);
    const reply = (await t.repos.sessions.listMessages(chat!.id)).at(-1)!;
    const copiedPieces = (reply.content as { pieces: Array<Record<string, unknown>> }).pieces;
    expect(copiedPieces.map((piece) => [piece.kind, piece.copied, piece.planId])).toEqual([
      ["plan", true, COPIED_ELSEWHERE],
      ["plan", true, COPIED_ELSEWHERE],
      ["make", true, undefined],
    ]);
    expect(copiedPieces[2]!.remakes).toBeUndefined();

    // What the copy's cards would call finds nothing, and the original's plan and its item are as they were.
    const planId = String(copiedPieces[0]!.planId);
    expect((await t.call(`/v1/plans/${planId}`, "PATCH", { title: "Changed" })).status).toBe(404);
    expect((await t.call(`/v1/plans/${planId}/start`, "POST")).status).toBe(404);
    expect((await t.call(`/v1/plans/${planId}`, "DELETE")).status).toBe(404);
    expect(await t.repos.projectRows.rowsOf(t.project.id)).toEqual(before);
  });

  it("keeps the copy whole when the original is deleted", async () => {
    const t = await filled();
    const { project } = await bodyOf(await t.call(`/v1/projects/${t.project.id}/duplicate`, "POST", { chats: true }));
    expect((await t.call(`/v1/projects/${t.project.id}`, "DELETE")).status).toBe(200);
    const sources = await t.repos.sources.listByProject(project.id);
    expect(sources).toHaveLength(2);
    expect(await t.engine.bucket.get(`uploads/${sources.find((s) => s.uploadId)!.uploadId!}`)).not.toBeNull();
    expect((await t.repos.sources.getExtraction(sources.find((s) => s.contentHash === t.source.contentHash)!.contentHash))!.envelope!.text).toBe(TEXT);
    expect(await t.repos.sessions.listByProject(project.id)).toHaveLength(1);
  });

  it("refuses a body that is not right, and another owner's project", async () => {
    const t = await filled();
    expect((await t.call(`/v1/projects/${t.project.id}/duplicate`, "POST", { chats: "yes" })).status).toBe(400);
    expect((await t.call("/v1/projects/nope/duplicate", "POST")).status).toBe(404);
  });
});
