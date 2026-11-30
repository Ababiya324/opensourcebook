/**
 * The key of a style's preview picture: a hash of what draws it (the style's file, the scenes tried and the drawing
 * version). Kept separate from src/preview.ts so reading the style list never pulls in the renderer or its packages.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { themeFrom } from "../engine/render/theme.ts";
import { toolkitStandsAlone, worldOf } from "../engine/style/world.ts";

export const NARRATION = "Every style draws the same scene its own way, with its own lines, colours and letters.";
export const SAMPLE = `@0
text t "A sample" role=title
row r gap=70
  circle a "idea" w=300
  box b "example" w=340 h=240
arrow a -> b
@6 keep
text ans "one look" role=answer
mark ring b
`;

/** How a preview is drawn; raised when that changes, so every kept picture is drawn again. */
const DRAWING = 2;

const STYLES = join(import.meta.dirname, "../styles");

/** What a preview is drawn from: the style's file as it is on disk, and the scenes to try, in order. */
export interface PreviewSource {
  /** The style file's text, exactly. */
  file: string;
  /** The scenes to try in order: the style's own, its world's whole toolkit scenes, the shared sample. */
  scenes: string[];
}

/** Reads what a style's picture is drawn from. */
export function previewSource(style: string, read: (id: string) => string = (id) => readFileSync(join(STYLES, `${id}.json`), "utf8")): PreviewSource {
  const file = read(style);
  const own = (JSON.parse(file) as { preview?: unknown }).preview;
  let toolkit: string[] = [];
  try {
    toolkit = (worldOf(themeFrom(style))?.toolkit ?? []).map((entry) => entry.write).filter(toolkitStandsAlone);
  } catch {
    // A style whose world does not read still has its own scene or the sample.
  }
  return { file, scenes: [...(typeof own === "string" && own.trim() ? [own] : []), ...toolkit, SAMPLE] };
}

/** The key of a style's picture: changes whenever anything that draws it changes. */
export function previewKey(source: PreviewSource): string {
  return createHash("sha256").update(JSON.stringify([DRAWING, NARRATION, source.file, source.scenes])).digest("hex").slice(0, 16);
}

/** Every style's picture key, read once per style file as it stands; for the style list, so a changed picture is a new address. */
export function stylePictureKey(style: string): string | undefined {
  try {
    return previewKey(previewSource(style));
  } catch {
    return undefined;
  }
}
