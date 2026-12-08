/**
 * Reviewing a made thing once it is finished (docs/api.md, "Reviewing a finished video").
 *
 *   POST /v1/outputs/:id/review   { note?, agent?, model?, effort? }   → 202 { job, reviewOf }
 *   POST /v1/outputs/:id/keep     → 200 { output: { id }, archived }   one of a reviewed pair kept, the other archived
 *
 * Only a format that declares it can (`FormatDefinition.reviewAfter`; today video) takes it, only for a made output
 * that was not reviewed, and once an output. It starts an ordinary job of that format on the output's own item, with
 * `reviewOf` in its input: a fresh viewer watches it blind, then its maker gets one turn with the notes, the person's
 * note first and for the maker only. The job writes a new output on that item, which the item shows; the one before
 * stays beside it, so the person can compare them and keep either. Nothing here names a format.
 */
import { authenticate, errorResponse, json, notFound, readJsonObject } from "../http";
import { isRecord } from "../net";
import type { GenerationJob, JsonObject } from "../jobs/types";
import { KEPT_KEY, CHECKPOINTS_KEY, readReviewOf } from "../studio/output-runner";
import type { JsonValue } from "../studio/types";
import type { PlacedOutput } from "../studio/repositories";
import type { WorkerExecutionContext } from "../types";
import { scheduleJob, type EngineDeps } from "../wiring";
import { jobView } from "./plans";

const MAX_NOTE = 2_000;
/** Jobs of an item that are still being made. */
const MAKING: readonly string[] = ["queued", "running", "waiting"];
/** A review that no longer stands for this output: it was stopped before it made anything. */
const GONE: readonly string[] = ["cancelled"];

export async function reviewAfter(request: Request, outputId: string, deps: EngineDeps, ctx: WorkerExecutionContext): Promise<Response> {
  const auth = await authenticate(request, deps.clientToken);
  if ("response" in auth) return auth.response;
  const stored = await deps.repos.outputs.getPlaced(outputId);
  if (!stored || stored.ownerId !== auth.ownerId || stored.archivedAt) return notFound("Output not found");
  const output = deps.registry.served(stored);
  const format = deps.registry.get(output.type);
  const thing = format?.descriptor.singular ?? output.type;
  const review = format?.reviewAfter;
  if (!format || !review) return errorResponse("cannot_review", `A ${thing} can't be reviewed once it is made.`, 409);

  const read = await readJsonObject(request);
  if ("response" in read) return read.response;
  const body = read.body;
  const problems: string[] = [];
  const text = (key: string, max = 200): string | undefined => {
    const value = body[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "string" || value.length > max) {
      problems.push(`${key} must be text of at most ${max} characters`);
      return undefined;
    }
    return value.trim() || undefined;
  };
  const note = text("note", MAX_NOTE);
  const agent = text("agent");
  const model = text("model");
  const effort = text("effort");
  if (problems.length > 0) return errorResponse("invalid_request", problems.join("; "), 400);

  // Once an output: a review of it asked for already, or it is itself a reviewed one, or it was reviewed when made.
  const madeBy = await deps.jobs.findByOutput?.(output.id);
  const jobs = output.nodeId ? ((await deps.jobs.listByNode?.(output.nodeId, 50)) ?? []) : [];
  if ((madeBy && readReviewOf(madeBy.input.reviewOf)) || reviewsOf(jobs, output.id).length > 0 || !review.can(output.payload)) {
    return errorResponse("already_reviewed", `This ${thing} was already reviewed once.`, 409);
  }
  // One making at a time on an item: its own job, a remake, or a review of what it made, still under way.
  if (jobs.some((job) => MAKING.includes(job.status))) return errorResponse("being_made", `This ${thing} is being made now. Wait for it to finish, or stop it, then try again.`, 409);

  const kept = keptOf(madeBy);
  const refused = await review.check({ payload: output.payload, ...(madeBy ? { madeBy: madeBy.id } : {}), kept, signal: request.signal });
  if (refused) return errorResponse("cannot_review", refused, 409);

  // Reviewed by whoever made it, on what it was made with, unless the person names another (or another model or effort).
  const made = review.madeWith?.(output.payload);
  const reviewer = agent ? { agent, ...(model ? { model } : {}), ...(effort ? { effort } : {}) } : (model || effort) && made ? { agent: made.agent, ...((model ?? made.model) ? { model: model ?? made.model } : {}), ...((effort ?? made.effort) ? { effort: effort ?? made.effort } : {}) } : undefined;

  const node = output.nodeId ? await deps.repos.plans.getNode(output.nodeId) : undefined;
  const key = request.headers.get("idempotency-key")?.trim();
  const { job, created } = await deps.jobs.create({
    ownerId: auth.ownerId,
    idempotencyKey: `review:${output.id}:${key && key.length <= 200 ? key : crypto.randomUUID()}`,
    kind: "output",
    type: output.type,
    ...(output.projectId ? { projectId: output.projectId } : {}),
    ...(output.planId ? { planId: output.planId } : {}),
    ...(output.nodeId ? { nodeId: output.nodeId } : {}),
    input: {
      sources: output.sources.map((source) => ({ sourceId: source.sourceId, ...(source.range ? { range: source.range } : {}) })),
      title: node?.title ?? output.title,
      ...(output.prompt !== undefined ? { prompt: output.prompt } : {}),
      settings: (isRecord(output.settings) ? output.settings : {}) as JsonValue,
      reviewOf: { outputId: output.id, ...(note ? { note } : {}), ...(reviewer ? { reviewer } : {}), ...(madeBy ? { madeBy: madeBy.id } : {}), kept },
    } as unknown as JsonObject,
  });
  if (created) scheduleJob(deps, job.id, ctx);
  return json({ job: { id: job.id, status: job.status, stage: job.stage, progress: job.progress }, reviewOf: { outputId: output.id } }, 202);
}

/**
 * Keeps one of a reviewed pair, the one before the review or the one after: the other is archived, and the item
 * shows the one kept. Refused for an output that is not one of such a pair, or whose other one is gone already.
 */
export async function keepReviewed(request: Request, outputId: string, deps: EngineDeps): Promise<Response> {
  const auth = await authenticate(request, deps.clientToken);
  if ("response" in auth) return auth.response;
  const output = await deps.repos.outputs.getPlaced(outputId);
  if (!output || output.ownerId !== auth.ownerId || output.archivedAt) return notFound("Output not found");
  const pair = await reviewFacts(deps, output);
  if (!pair.reviewPair) return errorResponse("not_a_pair", "There is no other version of this to choose between.", 409);
  const other = pair.reviewPair.before === output.id ? pair.reviewPair.after : pair.reviewPair.before;
  await deps.repos.outputs.archive(other);
  if (output.nodeId) {
    const result = await deps.repos.results.get(output.nodeId);
    if (result?.outputId === other) await deps.repos.results.set(output.nodeId, { outputId: output.id });
  }
  return json({ output: { id: output.id }, archived: other });
}

/**
 * What a made output says about reviewing it once finished (`GET /v1/outputs/:id`): `reviewsAfter` when it can be
 * reviewed now; `reviewing`, the job of its review while it is under way or after it failed; `reviewPair`, the one
 * before the review and the one after, while both are kept.
 */
export async function reviewFacts(
  deps: EngineDeps,
  output: Pick<PlacedOutput, "id" | "type" | "nodeId" | "ownerId" | "payload">,
): Promise<{ reviewsAfter?: true; reviewing?: Record<string, unknown>; reviewPair?: { before: string; after: string } }> {
  const format = deps.registry.get(output.type);
  if (!format?.reviewAfter) return {};
  const thing = format.descriptor.singular ?? output.type;
  const madeBy = await deps.jobs.findByOutput?.(output.id);
  const asked = madeBy ? readReviewOf(madeBy.input.reviewOf) : undefined;
  // The one after: its own job was the review. Kept as a pair while the one before is kept too.
  if (asked) {
    const before = await deps.repos.outputs.get(asked.outputId);
    return before && !before.archivedAt && before.ownerId === output.ownerId ? { reviewPair: { before: before.id, after: output.id } } : {};
  }
  const jobs = output.nodeId ? ((await deps.jobs.listByNode?.(output.nodeId, 50)) ?? []) : [];
  const review = reviewsOf(jobs, output.id)[0];
  if (!review) return format.reviewAfter.can(output.payload as never) ? { reviewsAfter: true } : {};
  if (review.status === "done" && review.outputId) {
    const after = await deps.repos.outputs.get(review.outputId);
    return after && !after.archivedAt ? { reviewPair: { before: output.id, after: after.id } } : {};
  }
  return review.status === "done" ? {} : { reviewing: jobView(review, thing) };
}

/** The review jobs of this output among an item's jobs, newest first, leaving out one stopped before it made anything. */
function reviewsOf(jobs: GenerationJob[], outputId: string): GenerationJob[] {
  return jobs.filter((job) => readReviewOf(job.input.reviewOf)?.outputId === outputId && !(GONE.includes(job.status) && !job.outputId));
}

/** What a finished job's maker kept to find its work again; on a job from before that was kept, its saved pieces. */
function keptOf(job: GenerationJob | undefined): Record<string, JsonValue> {
  const kept = job?.state[KEPT_KEY] ?? job?.state[CHECKPOINTS_KEY];
  return isRecord(kept) ? (kept as Record<string, JsonValue>) : {};
}
