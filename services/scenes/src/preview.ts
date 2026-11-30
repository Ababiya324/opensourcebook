/**
 * A picture of each style: one real frame of a small scene drawn in that style, about 360 by 640 (a third of the
 * portrait frame), rendered on first ask and kept on disk.
 *
 * The scene is the style's own: the one its file names as `preview`, else the first whole scene of its world's
 * toolkit that builds, else a shared sample. So the picture shows the style's world, and a style describes its own
 * picture like everything else about it.
 *
 * A kept picture is named by its key, a hash of what draws it (the style's file, the shared sample and the way a
 * preview is drawn). When a style's file changes, its key changes, so the next ask draws it again and the old one is
 * removed: the picker never shows a style's old look.
 */
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { buildScene, type SceneContext } from "./scene.ts";
import { renderStills } from "../pipeline/stages/scene.ts";
import { estimate } from "./voice.ts";
import { NARRATION, SAMPLE, previewKey, previewSource, stylePictureKey, type PreviewSource } from "./preview-key.ts";

export { NARRATION, SAMPLE, previewKey, previewSource, stylePictureKey, type PreviewSource };

/** The file a style's picture is kept in, for this key. */
export const previewFile = (dataDir: string, style: string, key: string) => join(dataDir, "previews", `${style}-${key}.jpg`);

/** Removes the style's kept pictures that are not this one (older keys, and the unkeyed name of before). */
export function forgetOldPreviews(dataDir: string, style: string, keep: string): void {
  const dir = join(dataDir, "previews");
  if (!existsSync(dir)) return;
  const name = new RegExp(`^${style.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:-[0-9a-f]{16})?\\.jpg$`);
  for (const entry of readdirSync(dir)) if (name.test(entry) && join(dir, entry) !== keep) rmSync(join(dir, entry), { force: true });
}

const inflight = new Map<string, Promise<string>>();

export function stylePreview(style: string, dataDir: string, source: PreviewSource = previewSource(style)): Promise<string> {
  const key = previewKey(source);
  const file = previewFile(dataDir, style, key);
  if (existsSync(file)) return Promise.resolve(file);
  let made = inflight.get(file);
  if (!made) {
    made = (async () => {
      const folder = join(dataDir, "previews", `.${style}-${key}`);
      mkdirSync(folder, { recursive: true });
      const c: SceneContext = { title: "Sample", idea: "", brief: "", style, frame: { width: 1080, height: 1920 }, scene: { id: "s1", narration: NARRATION, onScreenText: [], visual: "A sample", cites: [] }, timing: estimate(NARRATION) };
      const problems: string[] = [];
      for (const scene of source.scenes) {
        const built = await buildScene(c, scene, folder);
        if (!built.scene) {
          problems.push(built.problems.join("; "));
          continue;
        }
        const [still] = await renderStills(built.scene, built.theme, [built.scene.frames - 5], folder, 1 / 3);
        renameSync(still!, file);
        rmSync(folder, { recursive: true, force: true });
        forgetOldPreviews(dataDir, style, file);
        return file;
      }
      throw new Error(`no preview scene builds in ${style}: ${problems.join(" | ")}`);
    })().finally(() => inflight.delete(file));
    inflight.set(file, made);
  }
  return made;
}
