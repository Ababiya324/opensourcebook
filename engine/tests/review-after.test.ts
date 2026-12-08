/**
 * Reviewing a finished video once, on the person's ask (docs/api.md, "Reviewing a finished video"): over HTTP, with the
 * real plan runner, output runner and scenes maker, and a fake scenes service. The review is an ordinary job on the
 * video's own item that writes a new output there; the one before is kept beside it, and the person keeps either.
 */
import { afterEach, describe, expect, it } from "vitest";
import { videoDefinitionFor } from "../src/engines/video/definition";
import { VideoMakerRegistry } from "../src/engines/video/makers";
import { forgetScenesStatus, refreshScenesStatus, ScenesClient } from "../src/engines/video/scenes/client";
import { createScenesMaker } from "../src/engines/video/scenes/maker";
import { handleRequest } from "../src/index";
import { eventOf } from "../src/usage-stats";
import { PlanRunner } from "../src/studio/plan-runner";
import { FormatRegistry } from "../src/studio/registry";
import { authed, bodyOf, createTestEngine } from "./support/engine-harness";
import { FakeScenesService } from "./support/fake-scenes";

const TEXT = "Sunlight scatters off the small molecules of the air, and blue light scatters the most because its waves are short.\n\nAt sunset the light crosses far more air, so the blue is scattered away before it reaches you and the reds remain.";

afterEach(() => forgetScenesStatus());

async function setup(reviewer = "off") {
  const service = new FakeScenesService({ stepsPerRead: 50 });
  const client = new ScenesClient({ url: "http://127.0.0.1:8660", token: service.token }, service.fetch);
  const makers = new VideoMakerRegistry().register(createScenesMaker({ client, pollMs: 0, sleep: async () => undefined }));
  const registry = new FormatRegistry().register(videoDefinitionFor(makers));
  await refreshScenesStatus(client);
  const engine = createTestEngine({ registry, queue: true });
  engine.deps.videoMakers = makers;
  const runner = new PlanRunner({ repos: engine.deps.repos, jobs: engine.deps.jobs, registry, schedule: async (jobId) => void engine.sent.push(jobId) });
  engine.deps.plans = runner;
  engine.deps.consumer = { ...engine.deps.consumer, onFinished: (job) => runner.onJobFinished(job) };
  const call = async (path: string, method = "GET", body?: unknown) => {
    const response = await handleRequest(authed(path, { method, ...(body === undefined ? {} : { body }) }), engine.deps, engine.ctx);
    return { status: response.status, body: await bodyOf(response) };
  };
  const drain = async () => {
    for (let next = engine.sent.shift(); next; next = engine.sent.shift()) {
      engine.clock.advance(1000);
      await engine.deliver(next);
    }
  };
  const project = (await call("/v1/projects", "POST", { title: "Sky" })).body.project;
  const source = (await call("/v1/sources", "POST", { text: TEXT, projectId: project.id })).body.source;
  const plan = (await call(`/v1/projects/${project.id}/plans`, "POST", {})).body.plan;
  const item = (await call(`/v1/plans/${plan.id}/items`, "POST", {
    type: "video",
    title: "Why the sky is blue",
    level: 0,
    prompt: "Explain the colours of the sky.",
    settings: { minutes: 1, aspect: "portrait", style: "chalkboard", agent: "agent:codex:gpt-6", effort: "high", reviewer },
    sources: [{ sourceId: source.id }],
  })).body.items[0];
  await call(`/v1/plans/${plan.id}/approve`, "POST");
  await call(`/v1/plans/${plan.id}/start`, "POST");
  await drain();
  const made = (await call(`/v1/plans/${plan.id}/progress`)).body.items.find((one: any) => one.id === item.id);
  return { service, engine, call, drain, plan, item, made };
}

describe("reviewing a finished video", () => {
  it("reviews a finished video as a new output beside it, the note for the maker, by whoever made it", async () => {
    const t = await setup();
    const before = t.made.outputId;
    const shown = (await t.call(`/v1/outputs/${before}`)).body.output;
    expect(shown.reviewsAfter).toBe(true);
    expect(shown.payload.render.review).toBeUndefined();

    const asked = await t.call(`/v1/outputs/${before}/review`, "POST", { note: "Make the reds warmer" });
    expect(asked.status).toBe(202);
    expect(asked.body).toEqual({ job: { id: expect.any(String), status: "queued", stage: "queued", progress: 0 }, reviewOf: { outputId: before } });
    // While it runs, the one before says so and can't be asked again.
    const during = (await t.call(`/v1/outputs/${before}`)).body.output;
    expect(during.reviewsAfter).toBeUndefined();
    expect(during.reviewing).toMatchObject({ id: asked.body.job.id, status: "queued" });
    expect((await t.call(`/v1/plans/${t.plan.id}/progress`)).body.items[0].outputId).toBe(before);

    await t.drain();
    const madeBy = (await t.engine.deps.jobs.findByOutput!(before))!.id;
    const copy = t.service.videos.get(asked.body.job.id)!;
    // The scenes service gets a copy of the finished one, the person's note, and no reviewer: whoever made it reviews.
    expect(copy.reviewOf).toEqual({ of: madeBy, body: { id: asked.body.job.id, note: "Make the reds warmer" } });
    expect(t.service.videos.get(madeBy)!.state).toBe("done");

    // The item shows the reviewed one; the one before is kept beside it, and both say which is which.
    const item = (await t.call(`/v1/plans/${t.plan.id}/progress`)).body.items[0];
    const after = item.outputId;
    expect(after).not.toBe(before);
    const reviewed = (await t.call(`/v1/outputs/${after}`)).body.output;
    expect(reviewed.reviewPair).toEqual({ before, after });
    expect(reviewed.reviewsAfter).toBeUndefined();
    expect(reviewed.payload.render.review).toEqual({ state: "polished", asked: true });
    expect(reviewed.payload.scenes[0].narration).toMatch(/Reviewed\.$/);
    const old = (await t.call(`/v1/outputs/${before}`)).body.output;
    expect(old.archivedAt).toBeUndefined();
    expect(old.reviewPair).toEqual({ before, after });
    expect(old.reviewing).toBeUndefined();
    expect((await t.call(`/v1/plans/${t.plan.id}/outputs`)).body.outputs.map((one: any) => one.id).sort()).toEqual([before, after].sort());

    // A review is not counted as a video's making, nor kept as a making time.
    const job = (await t.engine.deps.jobs.get(asked.body.job.id))!;
    expect(eventOf(job)).toBeUndefined();
  });

  it("is asked once: a second ask is refused plainly, as is one on the reviewed video", async () => {
    const t = await setup();
    const before = t.made.outputId;
    expect((await t.call(`/v1/outputs/${before}/review`, "POST", {})).status).toBe(202);
    // While it runs, and once it is done.
    expect((await t.call(`/v1/outputs/${before}/review`, "POST", {})).body.error).toBe("already_reviewed");
    await t.drain();
    const second = await t.call(`/v1/outputs/${before}/review`, "POST", { note: "again" });
    expect(second.status).toBe(409);
    expect(second.body.error).toBe("already_reviewed");
    const after = (await t.call(`/v1/plans/${t.plan.id}/progress`)).body.items[0].outputId;
    expect((await t.call(`/v1/outputs/${after}/review`, "POST", {})).body.error).toBe("already_reviewed");
    // One scenes copy only.
    expect([...t.service.videos.values()].filter((video) => video.reviewOf)).toHaveLength(1);
  });

  it("is not offered for a video reviewed when it was made", async () => {
    const t = await setup("auto");
    const output = (await t.call(`/v1/outputs/${t.made.outputId}`)).body.output;
    if (output.payload.render.review) {
      expect(output.reviewsAfter).toBeUndefined();
      expect((await t.call(`/v1/outputs/${t.made.outputId}/review`, "POST", {})).body.error).toBe("already_reviewed");
    } else {
      // A default reviewer that is off makes an unreviewed video, which can be reviewed.
      expect(output.reviewsAfter).toBe(true);
    }
  });

  it("names another reviewer when the person picks one, and the maker's pick is left as it was", async () => {
    const t = await setup();
    const asked = await t.call(`/v1/outputs/${t.made.outputId}/review`, "POST", { agent: "claude", model: "opus", effort: "low" });
    expect(asked.status).toBe(202);
    await t.drain();
    const copy = t.service.videos.get(asked.body.job.id)!;
    expect(copy.reviewOf!.body).toEqual({ id: asked.body.job.id, reviewAgent: "claude", reviewModel: "opus", reviewEffort: "low" });
    expect(copy.body).toMatchObject({ agent: "codex", model: "gpt-6", effort: "high" });
  });

  it("keeps either of a reviewed pair: the other is archived and the item shows the one kept", async () => {
    const t = await setup();
    const before = t.made.outputId;
    await t.call(`/v1/plans/${t.plan.id}/items/${t.item.id}/done`, "POST", { outputId: before });
    await t.call(`/v1/outputs/${before}/review`, "POST", {});
    await t.drain();
    const after = (await t.call(`/v1/plans/${t.plan.id}/progress`)).body.items[0].outputId;
    // A done tick that named the one before names the reviewed one.
    expect((await t.engine.deps.repos.results.get(t.item.id))!.outputId).toBe(after);
    const kept = await t.call(`/v1/outputs/${before}/keep`, "POST");
    expect(kept).toEqual({ status: 200, body: { output: { id: before }, archived: after } });
    expect((await t.call(`/v1/plans/${t.plan.id}/progress`)).body.items[0].outputId).toBe(before);
    expect((await t.call(`/v1/outputs/${after}`)).body.output.archivedAt).toEqual(expect.any(String));
    expect((await t.call(`/v1/outputs/${before}`)).body.output.reviewPair).toBeUndefined();
    // No longer a pair: nothing to choose.
    expect((await t.call(`/v1/outputs/${before}/keep`, "POST")).body.error).toBe("not_a_pair");
  });

  it("leaves the video in place when the review cannot start, and answers 404 and 400 plainly", async () => {
    const t = await setup();
    expect((await t.call(`/v1/outputs/nope/review`, "POST", {})).status).toBe(404);
    expect((await t.call(`/v1/outputs/${t.made.outputId}/review`, "POST", { note: 5 })).status).toBe(400);
    t.service.options.draftGone = true;
    const gone = await t.call(`/v1/outputs/${t.made.outputId}/review`, "POST", {});
    expect(gone.status).toBe(409);
    expect(gone.body.error).toBe("cannot_review");
    const output = (await t.call(`/v1/outputs/${t.made.outputId}`)).body.output;
    expect(output.archivedAt).toBeUndefined();
    expect(output.reviewsAfter).toBe(true);
  });
});
