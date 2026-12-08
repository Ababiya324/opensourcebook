/**
 * A plan's finished videos in one zip (studio/plan-videos.ts, GET /v1/plans/:id/videos[/zip]): only finished videos
 * go in, each under its own title made safe and unique, and the counts say how many were left out.
 */
import { describe, expect, it } from "vitest";
import { ownerIdForToken } from "../src/http";
import { handleRequest } from "../src/index";
import { readEntry, readZipDirectory } from "../src/backup/zip";
import { safeFileName, uniqueNames } from "../src/studio/plan-videos";
import { CLIENT_TOKEN, authed, bodyOf, createTestEngine } from "./support/engine-harness";

const bytes = (seed: number) => new Uint8Array(5_000).map((_, i) => (i * seed) % 256);
const asset = (n: number) => String(n).repeat(64);

async function planWithVideos() {
  const engine = createTestEngine();
  const call = (path: string) => handleRequest(authed(path), engine.deps);
  const ownerId = await ownerIdForToken(CLIENT_TOKEN);
  const repos = engine.deps.repos;
  const { project } = await bodyOf(await handleRequest(authed("/v1/projects", { method: "POST", body: { title: "Tides" } }), engine.deps));
  const plan = await repos.plans.create({ ownerId, projectId: project.id, title: "Tides: a week" });
  const made = async (ord: number, title: string, render: Record<string, unknown> | undefined, file?: Uint8Array) => {
    const node = await repos.plans.addNode({ planId: plan.id, level: 0, ord, type: "video", title });
    if (file) await engine.bucket.put(`assets/${asset(ord + 1)}`, file, { httpMetadata: { contentType: "video/mp4" } });
    if (render) await repos.outputs.create({ ownerId, projectId: project.id, nodeId: node.id, type: "video", schemaVersion: 1, title, payload: { idea: title, scenes: [], render }, citations: [], sources: [] });
    return node;
  };
  const finished = (ord: number) => ({ by: "scenes", storyboard: false, url: `/v1/assets/${asset(ord + 1)}`, durationMs: 1000, scenes: [] });
  await made(0, "Why the sea rises", finished(0), bytes(3));
  await made(1, "Why the sea rises", finished(1), bytes(5));
  await made(2, "Moon/Earth: pull?", finished(2), bytes(7));
  await made(3, "A scene list only", { by: "scenes", storyboard: true, url: "", durationMs: 0, scenes: [] });
  await made(4, "Not made yet", undefined);
  // Not a video: never counted.
  await repos.plans.addNode({ planId: plan.id, level: 0, ord: 5, type: "quiz", title: "Check yourself" });
  return { engine, call, plan };
}

describe("a plan's videos in one zip", () => {
  it("says which finished videos go in and how many are not finished", async () => {
    const t = await planWithVideos();
    const { videos } = await bodyOf(await t.call(`/v1/plans/${t.plan.id}/videos`));
    expect(videos.fileName).toBe("Tides a week.zip");
    expect(videos.total).toBe(5);
    expect(videos.notFinished).toBe(2);
    expect(videos.included.map((v: any) => v.fileName)).toEqual(["Why the sea rises.mp4", "Why the sea rises (2).mp4", "Moon Earth pull.mp4"]);
  });

  it("streams a zip holding only the finished videos, each under its title", async () => {
    const t = await planWithVideos();
    const response = await t.call(`/v1/plans/${t.plan.id}/videos/zip`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toContain(`filename*=UTF-8''${encodeURIComponent("Tides a week.zip")}`);
    expect(response.headers.get("x-videos-included")).toBe("3");
    expect(response.headers.get("x-videos-total")).toBe("5");
    const zip = new Uint8Array(await response.arrayBuffer());
    const readAt = async (offset: number, length: number) => zip.slice(offset, offset + length);
    const entries = await readZipDirectory(zip.length, readAt);
    expect([...entries.keys()]).toEqual(["Why the sea rises.mp4", "Why the sea rises (2).mp4", "Moon Earth pull.mp4"]);
    expect(await readEntry(entries.get("Why the sea rises (2).mp4")!, readAt)).toEqual(bytes(5));
    expect(await readEntry(entries.get("Moon Earth pull.mp4")!, readAt)).toEqual(bytes(7));
  });

  it("answers 409 when no video is finished, and 404 for a plan that is not yours", async () => {
    const engine = createTestEngine();
    const ownerId = await ownerIdForToken(CLIENT_TOKEN);
    const { project } = await bodyOf(await handleRequest(authed("/v1/projects", { method: "POST", body: { title: "Empty" } }), engine.deps));
    const plan = await engine.deps.repos.plans.create({ ownerId, projectId: project.id, title: "Nothing yet" });
    await engine.deps.repos.plans.addNode({ planId: plan.id, level: 0, ord: 0, type: "video", title: "Soon" });
    const none = await handleRequest(authed(`/v1/plans/${plan.id}/videos/zip`), engine.deps);
    expect(none.status).toBe(409);
    expect((await bodyOf(none)).error).toBe("no_finished_videos");
    expect((await handleRequest(authed("/v1/plans/nope/videos"), engine.deps)).status).toBe(404);
  });
});

describe("file names", () => {
  it("keeps a title to what every file system takes", () => {
    expect(safeFileName('a/b\\c:d*e?f"g<h>i|j', "mp4", "video")).toBe("a b c d e f g h i j.mp4");
    expect(safeFileName("...  ", "mp4", "video")).toBe("video.mp4");
    expect(safeFileName("Ends with a dot.", "mp4", "video")).toBe("Ends with a dot.mp4");
  });

  it("numbers repeats, whatever their case", () => {
    expect(uniqueNames(["A.mp4", "a.mp4", "A.mp4", "B.mp4"])).toEqual(["A.mp4", "a (2).mp4", "A (3).mp4", "B.mp4"]);
  });
});
