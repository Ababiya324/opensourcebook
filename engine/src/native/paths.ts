/**
 * Where the native engine keeps its data, and where the repo's skills and packs live.
 */
/// <reference types="node" />
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** Marker written after a one-time copy from Miniflare's `.wrangler/state/v3`. */
export const MIGRATED_FROM_WRANGLER = ".migrated-from-wrangler";

/** Layout under the native data folder. */
export function nativePaths(dataDir: string) {
  const root = resolve(dataDir);
  return {
    root,
    db: join(root, "db.sqlite"),
    r2: join(root, "r2"),
    queue: join(root, "queue.sqlite"),
    migratedMarker: join(root, MIGRATED_FROM_WRANGLER),
  };
}

/**
 * The Open Sourcebook repo root: OPENSOURCEBOOK_ROOT, else a parent of this
 * file or of cwd that holds `skills/`, `packs/` and `engine/`.
 */
export function findRepoRoot(from: string = import.meta.dirname, cwd: string = process.cwd(), env: NodeJS.ProcessEnv = process.env): string | undefined {
  const named = env.OPENSOURCEBOOK_ROOT?.trim();
  if (named && isRepoRoot(named)) return resolve(named);
  for (const start of [from, cwd]) {
    let dir = resolve(start);
    for (let i = 0; i < 8; i += 1) {
      if (isRepoRoot(dir)) return dir;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return undefined;
}

function isRepoRoot(dir: string): boolean {
  return existsSync(join(dir, "skills")) && existsSync(join(dir, "packs")) && existsSync(join(dir, "engine"));
}
