/**
 * A full disk, said plainly. The launcher writes what npm, a build or a program prints to a log through a stream; on a
 * full disk that stream fails, and a stream that fails with no one listening ends the whole process with a stack
 * trace. `openLog` listens, stops writing, and notes whether the disk was full (from the stream's own error or from
 * what the child printed), so whoever ran the step can end with `diskFullMessage` instead.
 */
import type { ChildProcess } from "node:child_process";
import { createWriteStream, existsSync, statfsSync } from "node:fs";
import { dirname } from "node:path";
import type { Writable } from "node:stream";

/** True for an error that says the disk is full. */
export function isDiskFull(error: unknown): boolean {
  const code = (error as { code?: unknown } | undefined)?.code;
  return code === "ENOSPC" || code === "EDQUOT" || (error instanceof Error && SAYS_FULL.test(error.message));
}

const SAYS_FULL = /ENOSPC|no space left on device/i;

/** The bytes free on the disk that holds `path` (or its nearest folder that exists), or undefined when it cannot be read. */
export function freeBytes(path: string): number | undefined {
  let at = path;
  while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
  try {
    const s = statfsSync(at);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return undefined;
  }
}

/** "about 85 MB", "about 1.2 GB", "less than 1 MB". */
export function sizeWords(bytes: number): string {
  const mb = bytes / 1024 ** 2;
  if (mb < 1) return "less than 1 MB";
  if (mb < 1024) return `about ${Math.round(mb)} MB`;
  return `about ${(mb / 1024).toFixed(1)} GB`;
}

/**
 * What the launcher says when a step ran out of disk space: that the disk is full and about how much is free, what
 * could not finish, that nothing of the person's was changed, and to free space and run the same command again.
 */
export function diskFullMessage(what: string, path: string): string {
  const free = freeBytes(path);
  return `The disk is full${free === undefined ? "" : ` (${sizeWords(free)} free)`}, so Open Sourcebook could not finish ${what}. Nothing of yours was changed: your projects, your settings and your keys are as they were. Free some space, then run the same command again; it finishes what is left.`;
}

/** A log a step writes to that never throws: on any error it stops writing and remembers whether the disk was full. */
export interface Log {
  write(chunk: string | Buffer): void;
  /** Writes `text` last and resolves once the log is closed (at once when it already failed). */
  end(text?: string): Promise<void>;
  /** True when the disk was full: the log could not be written for it, or what was written says so. */
  readonly diskFull: boolean;
}

let seen = false;

/** True once any log of this process found the disk full: for a step that answers only whether it worked (a build). */
export const diskWasFull = () => seen;

/** Opens the stream a log writes to (a test gives one that fails). */
export type Opener = (file: string, options: { flags: "w" | "a" }) => Writable;

export function openLog(file: string, flags: "w" | "a" = "w", open: Opener = createWriteStream): Log {
  let failed = false;
  let diskFull = false;
  const full = () => {
    diskFull = true;
    seen = true;
  };
  const out = open(file, { flags });
  out.on("error", (error) => {
    failed = true;
    if (isDiskFull(error)) full();
  });
  const note = (chunk: string | Buffer) => {
    if (!diskFull && SAYS_FULL.test(typeof chunk === "string" ? chunk : chunk.toString("utf8"))) full();
  };
  return {
    get diskFull() {
      return diskFull;
    },
    write(chunk) {
      note(chunk);
      if (!failed && !out.destroyed && !out.writableEnded) out.write(chunk);
    },
    end(text = "") {
      note(text);
      return new Promise((resolve) => {
        if (failed || out.destroyed) return resolve();
        out.once("close", () => resolve());
        if (!out.writableEnded) out.end(text);
      });
    },
  };
}

/**
 * Everything a child prints, into the log. Read as it comes rather than piped, so a log that can no longer be written
 * never stops the child: what it prints is then dropped instead of left waiting.
 */
export function feed(log: Log, child: ChildProcess): void {
  child.stdout?.on("data", (chunk: Buffer) => log.write(chunk));
  child.stderr?.on("data", (chunk: Buffer) => log.write(chunk));
}
