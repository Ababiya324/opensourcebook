/**
 * Writes a small ready marker for a program that needs no Worker bundle (the native engine, the web app's static
 * build). The launcher's isStale checks for this file the way it once checked for runtime.json.
 *
 *   node touch-ready.ts --out <path>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const at = process.argv.indexOf("--out");
const out = at === -1 ? undefined : process.argv[at + 1];
if (!out) {
  console.error("touch-ready needs --out.");
  process.exit(1);
}
const path = resolve(out);
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, `${JSON.stringify({ ready: true, at: new Date().toISOString() }, null, 2)}\n`);
