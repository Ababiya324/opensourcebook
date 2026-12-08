/**
 * Every finished video of one plan, together in one zip named after the plan (#147; engine/docs/api.md, "A plan's
 * videos in one zip"). Each video is saved under its own title, made safe for every file system and numbered when
 * two titles are the same. A video still being made, stopped, failed or only a scene list is left out, and the
 * counts say how many were.
 */
import { assetIdsIn, assetKeyForId } from "../assets";
import { ZipWriter } from "../backup/zip";
import type { R2BucketLike } from "../types";
import type { PlacedOutput } from "./repositories";
import type { Plan, PlanNode } from "./repositories/plans";

/** The shape this is for; its outputs keep their file as `payload.render`. */
const VIDEO = "video";

export interface PlanVideo {
  itemId: string;
  outputId: string;
  title: string;
  /** Its name inside the zip. */
  fileName: string;
  /** The kept file (`/v1/assets/<id>`). */
  assetId: string;
}

export interface PlanVideos {
  /** What the zip is saved as. */
  fileName: string;
  /** The plan's videos to be made: its ticked video items that were not skipped. */
  total: number;
  included: PlanVideo[];
  /** `total` less those included. */
  notFinished: number;
}

/** A title kept to what every file system takes, with `ext` after it. */
export function safeFileName(title: string, ext: string, fallback: string): string {
  const base = [...title.normalize("NFKC")]
    .map((c) => (c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 120)
    .trim()
    .replace(/[. ]+$/, "");
  return `${base || fallback}.${ext}`;
}

/** Names made unique the way a file system compares them (case aside): a repeat becomes "Title (2).mp4". */
export function uniqueNames(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    let candidate = name;
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  });
}

/** The kept file of a finished video: a render that is not a scene list and points at a kept file. */
function finishedFile(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const render = (payload as Record<string, unknown>).render;
  if (!render || typeof render !== "object" || Array.isArray(render)) return undefined;
  const { storyboard, url } = render as Record<string, unknown>;
  if (storyboard !== false || typeof url !== "string") return undefined;
  return assetIdsIn(url)[0];
}

/**
 * Which of the plan's videos go in its zip. `outputs` are the plan's made things as served, newest first for each
 * item (`OutputRepository.listByPlan`); each item gives its newest finished video whose file is still kept.
 */
export async function planVideos(plan: Plan, nodes: PlanNode[], outputs: PlacedOutput[], bucket?: R2BucketLike): Promise<PlanVideos> {
  const wanted = nodes.filter((node) => node.type === VIDEO && node.enabled && node.status !== "skipped");
  const picked: Array<Omit<PlanVideo, "fileName">> = [];
  for (const node of wanted) {
    for (const output of outputs) {
      if (output.nodeId !== node.id || output.type !== VIDEO) continue;
      const assetId = finishedFile(output.payload);
      if (!assetId || (bucket && !(await bucket.head(assetKeyForId(assetId))))) continue;
      picked.push({ itemId: node.id, outputId: output.id, title: output.title || node.title, assetId });
      break;
    }
  }
  const names = uniqueNames(picked.map((video) => safeFileName(video.title, "mp4", "video")));
  return {
    fileName: safeFileName(plan.title ?? "", "zip", "videos"),
    total: wanted.length,
    included: picked.map((video, i) => ({ ...video, fileName: names[i]! })),
    notFinished: wanted.length - picked.length,
  };
}

/** Writes the included videos into `out` as one zip, each file read as it is written, then closes it. */
export async function writePlanVideos(bucket: R2BucketLike, videos: PlanVideos, out: WritableStreamDefaultWriter<Uint8Array>): Promise<void> {
  const zip = new ZipWriter(out);
  for (const video of videos.included) {
    const object = await bucket.get(assetKeyForId(video.assetId));
    if (object?.body) await zip.add(video.fileName, object.body);
  }
  await zip.finish();
}
