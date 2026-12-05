/**
 * Words for the agent that writes a set of flashcards
 * (engine/docs/flashcards.md): the source's details and the pictures it may
 * use.
 */
import { isAssetPath } from "../../assets";
import type { ByteType } from "../../cards/blocks";
import type { SourceEnvelope } from "../../types/source";
import type { SetMetadata } from "./types";

/// Compact one-line-per-asset manifest plus the media-block contract. Empty
/// when the source harvested no assets, so prompts stay unchanged there.
export function buildAssetManifestGuidance(source: SourceEnvelope): string {
  // Only pictures Open Sourcebook keeps can be shown (cards/pictures.ts); one kept only as a web address is left out.
  const assets = (source.assets ?? []).filter((asset) => isAssetPath(asset.url));
  if (assets.length === 0) return "";
  const lines = assets.map((asset) => {
    const parts = [`kind=${asset.kind}`];
    if (asset.page !== undefined) parts.push(`page=${asset.page}`);
    if (asset.timestampMs !== undefined) parts.push(`timestampMs=${asset.timestampMs}`);
    parts.push(`url=${asset.url}`);
    if (asset.caption) parts.push(`caption=${asset.caption.replace(/\s+/g, " ").trim()}`);
    return `[asset] ${parts.join(" ")}`;
  });
  return `Harvested source assets (REAL media extracted from the source; this manifest is complete):
${lines.join("\n")}
You may embed media ONLY through figure/gallery/clip/carousel/labelPicture blocks or linkPreview.imageURL and ONLY with these exact URLs. A picture is always one of these /v1/assets/ addresses: a web address of a picture is never shown, so never write one; a clip's url alone is the source video's own address. Never invent, guess, or transform media URLs.
Each asset may appear in AT MOST ONE block in the whole set — never reuse the same asset URL across figure/clip.posterURL/carousel/linkPreview. When the manifest has exactly one image, place it once (prefer figure) and omit imageURL elsewhere rather than repeating it.
Media block JSON shapes:
figure {"type":"figure","url":"/v1/assets/<id>","caption":"...","credit":"Page 12","systemIcon":"..."} — for PDF figures and charts; use credit for provenance such as "Page 12".
gallery {"type":"gallery","images":[{"url":"/v1/assets/<id>","caption":"..."}],"columns":2} — for image sets; 2-12 images, columns 2 or 3.
clip {"type":"clip","url":"<source video URL>","startSeconds":12,"endSeconds":34,"title":"...","posterURL":"/v1/assets/<id>","platform":"youtube"} — for video time ranges; url must be the source video URL, platform is youtube|tiktok|instagram|vimeo|web. When the manifest carries a frame asset whose timestampMs matches the clip's startSeconds (chapter boundary), posterURL MUST be that frame asset — a real frame from that moment beats a bare player.
A picture belongs on the card that asks about it (the front of a picture card) or on the card whose answer it shows. A figure's caption never gives away the answer its card asks for.`;
}

export function buildMetadataFromSource(source: SourceEnvelope, fallbackType: ByteType): SetMetadata {
  const firstLine = source.text
    .split(/\n|\.|!/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return {
    type: source.kind === "unknown" || source.kind === "text" || source.kind === "web" || source.kind === "pdf" || source.kind === "youtube" || source.kind === "social" ? fallbackType : source.kind,
    title: source.title ?? firstLine?.slice(0, 140) ?? "Saved source",
    subtitle: source.author ? `${source.author}${source.sourceDomain ? ` · ${source.sourceDomain}` : ""}` : source.sourceDomain ?? "Saved source",
    ...(source.sourceDomain ? { sourceDomain: source.sourceDomain } : {}),
    ...(source.author ? { author: source.author } : {}),
    tags: [],
    ...(source.excerpt ? { excerpt: source.excerpt } : {}),
    ...(source.metadata.durationText ? { durationText: source.metadata.durationText } : {}),
  };
}
