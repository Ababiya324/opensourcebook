/**
 * Every pack's skill files as text, by their path inside the repo's
 * top-level `packs/` (docs/STRUCTURE.md, "Pack"). On Node the folder is
 * read from disk; the static imports remain so the Worker bundle (and the
 * CLI parity check of this file) still see every pack file listed here.
 */
import study from "../../../../packs/study/SKILL.md";
import { readMarkdownTree } from "./disk-files";

/** Bundled pack files (Worker / fallback when the repo folder is unavailable). */
export const PACK_FILES: Record<string, string> = {
  "study/SKILL.md": study,
};

/**
 * Bundled pack paths with disk text overlaid when the repo is available.
 * Extra pack folders on disk are included (packs are listed by being there).
 */
export function packFilesFromDiskOrBundle(): Record<string, string> {
  const disk = readMarkdownTree("packs");
  if (!disk) return PACK_FILES;
  return { ...PACK_FILES, ...disk };
}
