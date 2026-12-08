/**
 * "Check for updates automatically" (Settings › Updates): on unless the person turned it off. Kept in the state folder
 * as `update-settings.json`, read by the launcher (cli/updates.ts) and by the desktop app (desktop/src/main.ts), which
 * share that folder. Off means no look in the background; "Check for updates" in Settings still looks.
 *
 * It needs nothing but Node's own modules: the desktop app's build carries it.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const UPDATE_SETTINGS_FILE = "update-settings.json";

/** Whether the look in the background runs: true unless the file says `"auto": false`. */
export function autoCheckOn(stateDir: string): boolean {
  try {
    const kept = JSON.parse(readFileSync(join(stateDir, UPDATE_SETTINGS_FILE), "utf8")) as { auto?: unknown };
    return kept?.auto !== false;
  } catch {
    return true;
  }
}

export function setAutoCheck(stateDir: string, on: boolean): void {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, UPDATE_SETTINGS_FILE), `${JSON.stringify({ auto: on }, null, 2)}\n`);
}
