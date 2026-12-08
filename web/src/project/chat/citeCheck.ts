import type { CiteSupport, Message } from "../../api/types";
import { t } from "../../strings";

/** A check still marked running this long after it began has died with the engine; it can be started again. */
const STALE_CHECK_MS = 15 * 60_000;

/** Where checking a reply's cites stands: running, done, failed (or died), or never asked. */
export function citeCheckState(message: Message, now: number = Date.now()): "running" | "done" | "failed" | undefined {
  const check = message.citeCheck;
  if (!check) return undefined;
  if (check.state === "running") return now - Date.parse(check.startedAt) < STALE_CHECK_MS ? "running" : "failed";
  return check.state;
}

/** Whether a finished reply has cites with quotes, the only ones that can be checked. */
export function canCheckCites(message: Message): boolean {
  return message.state !== "running" && (message.cites ?? []).some((cite) => Boolean(cite.quote));
}

/**
 * What a checked cite says beyond its number, in the chat and in made things (chat/cite-support.ts and
 * engines/cite-support.ts in the engine): nothing when its passage supports
 * the sentence; a small mark when it only partly does or may not; a note when it could not be judged.
 */
export function supportOf(cite: { support?: CiteSupport | undefined }): { mark?: string; words: string; verdict: "partly" | "not" | "unjudged" } | undefined {
  const verdict = cite.support?.verdict;
  if (verdict === "partly") return { mark: "~", words: t("pieceViews.supportPartly"), verdict };
  if (verdict === "not") return { mark: "!", words: t("pieceViews.supportNot"), verdict };
  if (verdict === "unjudged") return { words: t("pieceViews.supportUnjudged"), verdict };
  return undefined;
}
