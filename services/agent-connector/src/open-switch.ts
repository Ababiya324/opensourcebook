/**
 * The person's switch for each agent that nothing can hold to its folder on this computer: off until they turn it on,
 * and then a workspace turn of that agent gets its shell, files and web with nothing holding it (`open`). Kept in the
 * connector's own folder in the home folder (`open-access.json`), never in an agent's own settings. An agent held on
 * this computer (its own sandbox, or the box) has no switch: what is kept for it is never read.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { connectorHome } from "./names.ts";

export const OPEN_SWITCH_FILE = "open-access.json";

/** Where the switches are kept: the connector's own folder in `home`. */
export const openSwitchFile = (home: string) => join(connectorHome(home), OPEN_SWITCH_FILE);

export class OpenSwitches {
  private readonly on = new Set<string>();
  private readonly file: string | undefined;

  /** With no file, the switches live only as long as this connector (tests). */
  constructor(file?: string) {
    this.file = file;
    if (!file) return;
    try {
      const kept = JSON.parse(readFileSync(file, "utf8")) as { on?: unknown };
      for (const id of Array.isArray(kept.on) ? kept.on : []) if (typeof id === "string") this.on.add(id);
    } catch {
      // None kept yet, or unreadable: every switch is off, the safe side.
    }
  }

  isOn(agentId: string): boolean {
    return this.on.has(agentId);
  }

  /** Turns one on or off and keeps it. Throws when it could not be kept, so the person is never told it is on when it is not. */
  set(agentId: string, on: boolean): void {
    const next = new Set(this.on);
    if (on) next.add(agentId);
    else next.delete(agentId);
    if (this.file) {
      mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
      const temp = `${this.file}.${process.pid}.tmp`;
      writeFileSync(temp, `${JSON.stringify({ on: [...next].sort() }, null, 2)}\n`, { mode: 0o600 });
      renameSync(temp, this.file);
    }
    this.on.clear();
    for (const id of next) this.on.add(id);
  }
}
