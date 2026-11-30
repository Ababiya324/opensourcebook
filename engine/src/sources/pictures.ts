/**
 * The pictures a thing's sources hold that Open Sourcebook keeps: a PDF's
 * figures, a deck's slides, a video's frames, a page's pictures. Each comes
 * with what it is cited by: the source it is from, and its page or time and
 * its caption when the source gives them. Only a kept picture
 * (`/v1/assets/<id>`) is listed (cards/pictures.ts), so one known only by a
 * web address is left out. A made thing that shows one (a quiz question, a
 * guide's point) names it from this list and nothing else.
 */
import { isAssetPath } from "../assets";
import type { NodeSource } from "../studio/types";

const STILL = new Set(["image", "figure", "slide", "frame", "thumbnail"]);

export interface SourcePicture {
  url: string;
  /** The source's id, so the picture is cited by the source it is from. */
  sourceId: string;
  /** The source's title as the person sees it. */
  source: string;
  kind: string;
  caption?: string;
  page?: number;
  timestampMs?: number;
  width?: number;
  height?: number;
}

/** Every kept picture of these sources, each once, in the sources' order. */
export function sourcePictures(sources: readonly NodeSource[]): SourcePicture[] {
  const seen = new Set<string>();
  return sources.flatMap((source) =>
    (source.envelope.assets ?? [])
      .filter((asset) => STILL.has(asset.kind) && isAssetPath(asset.url) && !seen.has(asset.url) && seen.add(asset.url))
      .map((asset) => ({
        url: asset.url,
        sourceId: source.sourceId,
        source: source.title?.trim() || source.envelope.title?.trim() || "a source",
        kind: asset.kind,
        ...(asset.caption?.trim() ? { caption: asset.caption.replace(/\s+/g, " ").trim() } : {}),
        ...(asset.page !== undefined ? { page: asset.page } : {}),
        ...(asset.timestampMs !== undefined ? { timestampMs: asset.timestampMs } : {}),
        ...(asset.width ? { width: asset.width } : {}),
        ...(asset.height ? { height: asset.height } : {}),
      })),
  );
}

/** Where in its source a picture is, in words: "page 3", "at 1:05", or nothing. */
export function pictureSpot(picture: Pick<SourcePicture, "page" | "timestampMs">): string | undefined {
  if (picture.page !== undefined) return `page ${picture.page}`;
  if (picture.timestampMs === undefined) return undefined;
  const seconds = Math.floor(picture.timestampMs / 1000);
  return `at ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
