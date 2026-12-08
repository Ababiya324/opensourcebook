/**
 * A project as one file and back (studio/bundle.ts): GET /v1/projects/:id/export
 * and POST /v1/projects/import, over the real routes and SQL, with the files
 * a bundle carries, and the example kept in the repo.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AssetStore } from "../src/assets";
import { ownerIdForToken } from "../src/http";
import { handleRequest } from "../src/index";
import { CLIENT_TOKEN, authed, bodyOf, createTestEngine } from "./support/engine-harness";

const TEXT = "# Tides\n\nThe Moon's pull raises the sea on the side of the Earth facing it. A second bulge forms on the far side.";

async function setup() {
  const engine = createTestEngine();
  const call = (path: string, method = "GET", body?: unknown) => handleRequest(authed(path, { method, ...(body === undefined ? {} : { body }) }), engine.deps);
  const ownerId = await ownerIdForToken(CLIENT_TOKEN);
  const { project } = await bodyOf(await call("/v1/projects", "POST", { title: "Tides" }));
  const added = await bodyOf(await call("/v1/sources", "POST", { text: TEXT, projectId: project.id }));
  const repos = engine.deps.repos;
  const source = (await repos.sources.get(added.source.id))!;
  const [chunk] = await repos.sources.listChunks(source.contentHash);
  const chat = await repos.sessions.create({ ownerId, projectId: project.id, title: "What makes tides" });
  await repos.sessions.append(chat.id, { role: "user", content: { text: "What makes tides?" } });
  const plan = await repos.plans.create({ ownerId, projectId: project.id, sessionId: chat.id, title: "Tides in two steps" });
  const good = { sourceId: source.id, spot: "passage", chunkId: chunk!.id, quote: "The Moon's pull raises the sea" };
  const bad = { sourceId: source.id, spot: "passage", chunkId: chunk!.id, quote: "words the source never says" };
  await repos.sessions.append(chat.id, {
    role: "assistant",
    content: {
      text: "The Moon pulls the sea.",
      state: "done",
      pieces: [
        { kind: "text", text: "Not said by the source.", cites: [0] },
        { kind: "text", text: "The Moon pulls the sea.", cites: [1] },
        { kind: "plan", planId: plan.id, action: "created" },
      ],
      cites: [bad, good],
    },
  });
  // A reply still being written is not kept.
  await repos.sessions.append(chat.id, { role: "assistant", content: { text: "", pieces: [], state: "running" } });
  const quizNode = await repos.plans.addNode({ planId: plan.id, level: 0, ord: 0, type: "quiz", title: "Check the two bulges" });
  await repos.plans.setNodeSources(quizNode.id, [{ sourceId: source.id }]);
  await repos.outputs.create({
    ownerId,
    projectId: project.id,
    nodeId: quizNode.id,
    type: "quiz",
    schemaVersion: 1,
    title: "Check the two bulges",
    payload: { questions: [{ prompt: "How many bulges?" }] },
    citations: [good],
    sources: [{ sourceId: source.id }],
  });
  await repos.plans.updateNode(quizNode.id, { status: "done" });
  const videoNode = await repos.plans.addNode({ planId: plan.id, level: 1, ord: 0, type: "video", title: "Tides, drawn" });
  await repos.outputs.create({ ownerId, projectId: project.id, nodeId: videoNode.id, type: "video", schemaVersion: 1, title: "Tides, drawn", payload: { url: "/v1/assets/abc" } });
  await repos.plans.updateNode(videoNode.id, { status: "done" });
  await repos.plans.setStageDate(plan.id, 1, "2026-12-01");
  await repos.plans.setStatus(plan.id, "running");
  await repos.plans.setStatus(plan.id, "done");
  return { engine, call, project, source };
}

describe("GET /v1/projects/:id/export", () => {
  it("writes the sources' text, the finished chat and the plans with what they made", async () => {
    const t = await setup();
    const response = await t.call(`/v1/projects/${t.project.id}/export`);
    expect(response.status).toBe(200);
    const { bundle } = await bodyOf(response);
    expect(bundle).toMatchObject({ opensourcebook: "project", version: 1, project: { title: "Tides" } });
    expect(bundle).not.toHaveProperty("re");
    expect(bundle.sources).toEqual([{ key: "s1", kind: "text", title: "Tides", text: TEXT }]);
    const [chat] = bundle.chats;
    expect(chat.title).toBe("What makes tides");
    expect(chat.messages.map((m: any) => m.role)).toEqual(["user", "assistant"]);
    expect(chat.messages[1].content.state).toBeUndefined();
    expect(chat.messages[1].content.cites[1]).toEqual({ source: "s1", quote: "The Moon's pull raises the sea" });
    expect(chat.messages[1].content.pieces[2]).toMatchObject({ kind: "plan", planId: "p1" });
    const [plan] = bundle.plans;
    expect(plan).toMatchObject({ key: "p1", chat: chat.key, title: "Tides in two steps", status: "done" });
    expect(plan.items[0]).toMatchObject({ type: "quiz", status: "done", sources: ["s1"], output: { title: "Check the two bulges", citations: [{ source: "s1" }] } });
    // The video's file is not in the bundle, so the item goes back to waiting.
    expect(plan.items[1]).toMatchObject({ type: "video", status: "pending" });
    expect(plan.items[1].output).toBeUndefined();
  });

  it("is a 404 for a project that is not there", async () => {
    const t = await setup();
    expect((await t.call("/v1/projects/nope/export")).status).toBe(404);
  });
});

describe("POST /v1/projects/import", () => {
  it("makes a new project from a bundle, finding every cite again word for word", async () => {
    const t = await setup();
    const { bundle } = await bodyOf(await t.call(`/v1/projects/${t.project.id}/export`));
    const response = await t.call("/v1/projects/import", "POST", { bundle, example: "tides" });
    expect(response.status).toBe(201);
    const body = await bodyOf(response);
    expect(body.project).toMatchObject({ title: "Tides", settings: { example: "tides" } });
    expect(body.droppedCites).toBe(1);
    const id = body.project.id;
    expect(id).not.toBe(t.project.id);

    const { sources } = await bodyOf(await t.call(`/v1/projects/${id}/sources`));
    expect(sources).toHaveLength(1);
    const { chats } = await bodyOf(await t.call(`/v1/projects/${id}/chats`));
    expect(chats.map((c: any) => c.title)).toEqual(["What makes tides"]);
    const { messages } = await bodyOf(await t.call(`/v1/chats/${chats[0].id}`));
    const { plans } = await bodyOf(await t.call(`/v1/projects/${id}/plans`));
    const reply = messages[1];
    // The cite whose words are not in the source is gone, and the pieces point at the one kept.
    expect(reply.cites).toHaveLength(1);
    expect(reply.cites[0]).toMatchObject({ sourceId: sources[0].id, spot: "passage", quote: "The Moon's pull raises the sea" });
    expect(reply.pieces[0].cites).toEqual([]);
    expect(reply.pieces[1].cites).toEqual([0]);
    expect(reply.pieces[2].planId).toBe(plans[0].id);

    const { outputs } = await bodyOf(await t.call(`/v1/projects/${id}/outputs`));
    expect(outputs.map((o: any) => o.title)).toEqual(["Check the two bulges"]);
    const view = await bodyOf(await t.call(`/v1/plans/${plans[0].id}`));
    expect(view.plan.status).toBe("done");
    expect(view.items.map((i: any) => [i.title, i.status, Boolean(i.outputId)])).toEqual([
      ["Check the two bulges", "done", true],
      ["Tides, drawn", "pending", false],
    ]);
    expect(view.stages).toEqual([{ level: 1, dueOn: "2026-12-01" }]);
  });

  it("reads a file exported before the rename, marked re, and one marked opensourcebook", async () => {
    const t = await setup();
    const { bundle } = await bodyOf(await t.call(`/v1/projects/${t.project.id}/export`));
    const { opensourcebook: _mark, ...rest } = bundle;
    const old = await t.call("/v1/projects/import", "POST", { bundle: { re: "project", ...rest } });
    expect(old.status).toBe(201);
    const made = (await bodyOf(old)).project;
    expect(made.title).toBe("Tides");
    expect((await t.call("/v1/projects/import", "POST", { bundle })).status).toBe(201);
    // Written out again, it carries the new mark only.
    const again = await bodyOf(await t.call(`/v1/projects/${made.id}/export`));
    expect(again.bundle.opensourcebook).toBe("project");
    expect(again.bundle).not.toHaveProperty("re");
  });

  it("refuses what is not a bundle and an example name that is not a folder name", async () => {
    const t = await setup();
    for (const bundle of [undefined, {}, { opensourcebook: "project", version: 9, project: { title: "x" } }, { opensourcebook: "project", version: 1, project: { title: "" } }, { opensourcebook: "project", version: 1, project: { title: "x" }, sources: [{ key: "s1" }] }, { re: "project", version: 9, project: { title: "x" } }, { re: "thing", version: 1, project: { title: "x" } }]) {
      const response = await t.call("/v1/projects/import", "POST", { bundle });
      expect(response.status).toBe(400);
      expect((await bodyOf(response)).error).toBe("invalid_bundle");
    }
    const { bundle } = await bodyOf(await t.call(`/v1/projects/${t.project.id}/export`));
    expect((await t.call("/v1/projects/import", "POST", { bundle, example: "../up" })).status).toBe(400);
  });
});

describe("a bundle that carries its files (a finished example)", () => {
  const VIDEO = new TextEncoder().encode("not really an mp4, but bytes all the same");
  const PDF = new TextEncoder().encode("%PDF- a stand-in for the source's own file");
  const PAGES = "Cones come in three kinds.\fRed-green colour blindness is more common in men.";

  async function sha(bytes: Uint8Array): Promise<string> {
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.buffer as ArrayBuffer)), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

  /** A project with a made video whose file is kept here, picked for one agent, written out. */
  async function exported() {
    const t = await setup();
    const repos = t.engine.deps.repos;
    const ownerId = await ownerIdForToken(CLIENT_TOKEN);
    const asset = (await new AssetStore(t.engine.deps.bucket).putAsset(VIDEO, { kind: "video", contentType: "video/mp4" }))!;
    const [chunk] = await repos.sources.listChunks(t.source.contentHash);
    const plan = await repos.plans.create({ ownerId, projectId: t.project.id, title: "Made on its own", direct: true });
    const node = await repos.plans.addNode({
      planId: plan.id,
      level: 1,
      ord: 0,
      type: "video",
      title: "Tides, drawn",
      settings: { style: "whiteboard", agent: "agent:claude:opus", effort: "high", reviewer: "agent:claude:sonnet" },
    });
    const cite = { sourceId: t.source.id, chunkId: chunk!.id, spot: "passage", quote: "The Moon's pull raises the sea" };
    await repos.outputs.create({
      ownerId,
      projectId: t.project.id,
      nodeId: node.id,
      type: "video",
      schemaVersion: 1,
      title: "Tides, drawn",
      payload: { render: { url: asset.url, assetId: asset.id, maker: { agent: { id: "claude", model: "opus" } } }, scenes: [{ id: "s1", cites: [cite] }] },
      citations: [cite],
    });
    await repos.plans.updateNode(node.id, { status: "done" });
    await repos.plans.setStatus(plan.id, "running");
    await repos.plans.setStatus(plan.id, "done");
    const { bundle } = await bodyOf(await t.call(`/v1/projects/${t.project.id}/export`));
    return { bundle, asset };
  }

  it("writes out a made thing whose file is kept here, naming the file, its cites by source key and no agent picks", async () => {
    const { bundle, asset } = await exported();
    expect(bundle.files).toEqual([{ asset: asset.id, name: "video-1.mp4", contentType: "video/mp4" }]);
    const [item] = bundle.plans.find((p: any) => p.direct).items;
    expect(item).toMatchObject({ type: "video", status: "done", settings: { style: "whiteboard" } });
    for (const key of ["agent", "effort", "reviewer"]) expect(item.settings).not.toHaveProperty(key);
    // Who made it stays in what it made.
    expect(item.output.payload.render.maker.agent).toEqual({ id: "claude", model: "opus" });
    expect(item.output.payload.scenes[0].cites).toEqual([{ quote: "The Moon's pull raises the sea", source: "s1" }]);
  });

  it("brings the file in with the bundle, in another engine, so the video plays there", async () => {
    const { bundle, asset } = await exported();
    const other = await setup();
    const response = await other.call("/v1/projects/import", "POST", { bundle, example: "tides", files: { [asset.id]: base64(VIDEO) } });
    expect(response.status).toBe(201);
    const { project, droppedOutputs } = await bodyOf(response);
    expect(droppedOutputs).toBe(0);
    const { outputs } = await bodyOf(await other.call(`/v1/projects/${project.id}/outputs`));
    expect(outputs.map((o: any) => o.type).sort()).toEqual(["quiz", "video"]);
    const served = await handleRequest(new Request(`https://engine.test/v1/assets/${asset.id}`), other.engine.deps);
    expect(served.status).toBe(200);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(VIDEO);
    const { sources } = await bodyOf(await other.call(`/v1/projects/${project.id}/sources`));
    const made = (await other.engine.deps.repos.outputs.get(outputs.find((o: any) => o.type === "video").id))!;
    const scene = (made.payload as any).scenes[0].cites[0];
    expect(scene).toMatchObject({ sourceId: sources[0].id, quote: "The Moon's pull raises the sea" });
    expect(scene).toHaveProperty("chunkId");
    const { plans } = await bodyOf(await other.call(`/v1/projects/${project.id}/plans`));
    expect(plans.some((p: any) => p.direct)).toBe(true);
  });

  it("leaves a made thing out, as before, when its file does not come with the bundle", async () => {
    const { bundle } = await exported();
    const other = await setup();
    expect((await bodyOf(await other.call("/v1/projects/import", "POST", { bundle }))).droppedOutputs).toBe(1);
  });

  it("refuses a file whose bytes are not the file the bundle names", async () => {
    const { bundle, asset } = await exported();
    const other = await setup();
    const response = await other.call("/v1/projects/import", "POST", { bundle, files: { [asset.id]: base64(new TextEncoder().encode("other bytes")) } });
    expect(response.status).toBe(400);
    expect((await bodyOf(response)).error).toBe("invalid_bundle");
  });

  it("keeps each source's kind, its link, its own file and its pages, and the chats in the bundle's order", async () => {
    const t = await setup();
    const file = await sha(PDF);
    const bundle = {
      opensourcebook: "project",
      version: 1,
      project: { title: "Seeing colour" },
      sources: [
        { key: "s1", kind: "youtube", title: "A lecture", text: "The S cone is coded on an autosome.", url: "https://www.youtube.com/watch?v=abc" },
        { key: "s2", kind: "pdf", title: "A fact sheet", text: PAGES, file },
      ],
      chats: ["Landing", "Question", "Plan"].map((title, i) => ({ key: `c${i + 1}`, title, messages: [{ role: "user", content: { text: title } }] })),
      files: [{ asset: file, name: "source-2.pdf", contentType: "application/pdf" }],
    };
    const { project } = await bodyOf(await t.call("/v1/projects/import", "POST", { bundle, files: { [file]: base64(PDF) } }));
    // Added one after another here, on a clock that stands still: listed by kind to compare.
    const sources = (await bodyOf(await t.call(`/v1/projects/${project.id}/sources`))).sources.sort((a: any, b: any) => b.kind.localeCompare(a.kind));
    expect(sources.map((s: any) => [s.kind, s.title, s.url])).toEqual([
      ["youtube", "A lecture", "https://www.youtube.com/watch?v=abc"],
      ["pdf", "A fact sheet", undefined],
    ]);
    const own = await handleRequest(authed(`/v1/sources/${sources[1].id}/file`), t.engine.deps);
    expect(own.status).toBe(200);
    expect(new Uint8Array(await own.arrayBuffer())).toEqual(PDF);
    const pdf = (await t.engine.deps.repos.sources.get(sources[1].id))!;
    expect((await t.engine.deps.repos.sources.listChunks(pdf.contentHash)).map((c) => c.locator?.page)).toEqual([1, 2]);
    const { chats } = await bodyOf(await t.call(`/v1/projects/${project.id}/chats`));
    expect(chats.map((c: any) => c.title)).toEqual(["Landing", "Question", "Plan"]);
    // Written out again, it is the same.
    const again = (await bodyOf(await t.call(`/v1/projects/${project.id}/export`))).bundle;
    expect(again.chats.map((c: any) => c.title)).toEqual(["Landing", "Question", "Plan"]);
    expect(again.sources.map((s: any) => [s.kind, s.url, s.file]).sort().reverse()).toEqual([
      ["youtube", "https://www.youtube.com/watch?v=abc", undefined],
      ["pdf", undefined, file],
    ]);
    expect(again.files).toEqual([{ asset: file, name: expect.stringMatching(/^source-[12]\.pdf$/), contentType: "application/pdf" }]);
  });
});

describe("the example kept in the repo", () => {
  it("imports with its sources, its made things with their files and all its chats", async () => {
    const folder = join(__dirname, "../../examples/eye-colour");
    const bundle = JSON.parse(readFileSync(join(folder, "project.json"), "utf8"));
    const files = Object.fromEntries(bundle.files.map((f: any) => [f.asset, readFileSync(join(folder, f.name)).toString("base64")]));
    const t = await setup();
    const response = await t.call("/v1/projects/import", "POST", { bundle, example: "eye-colour", files });
    expect(response.status).toBe(201);
    const { project, droppedOutputs, droppedCites } = await bodyOf(response);
    expect([droppedOutputs, droppedCites]).toEqual([0, 0]);
    const { sources } = await bodyOf(await t.call(`/v1/projects/${project.id}/sources`));
    expect(sources.map((s: any) => s.kind).sort()).toEqual(["pdf", "web", "youtube"]);
    const { outputs } = await bodyOf(await t.call(`/v1/projects/${project.id}/outputs`));
    expect(outputs.map((o: any) => o.type).sort()).toEqual(["audio", "flashcards", "quiz", "video"]);
    for (const file of bundle.files) {
      const pdf = sources.find((s: any) => s.kind === "pdf");
      const served = await handleRequest(file.name.startsWith("source-") ? authed(`/v1/sources/${pdf.id}/file`) : new Request(`https://engine.test/v1/assets/${file.asset}`), t.engine.deps);
      expect(served.status).toBe(200);
    }
    const { chats } = await bodyOf(await t.call(`/v1/projects/${project.id}/chats`));
    expect(chats.map((c: any) => c.title)).toEqual(bundle.chats.map((c: any) => c.title));
    // The plan drafted in a chat comes back a draft, nothing in it made, ready for Start.
    const { plans } = await bodyOf(await t.call(`/v1/projects/${project.id}/plans`));
    expect(plans.filter((p: any) => p.status === "draft")).toHaveLength(1);
    // Nothing in it names the agent that made it as the one to use next.
    for (const plan of plans) {
      const view = await bodyOf(await t.call(`/v1/plans/${plan.id}`));
      for (const item of view.items) expect(item.settings?.agent).toBeUndefined();
    }
  });
});
