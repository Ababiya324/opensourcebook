import type { ChatCommand, FormatDescriptor } from "../../api/types";
import { findFormat } from "../../design/formatLook";
import { t } from "../../strings";

/** How long ago, in a few plain words: "now", "5 min ago", "3 hours ago", "yesterday", "2 days ago". */
export function ago(at: string, now: number): string {
  const ms = now - Date.parse(at);
  if (!Number.isFinite(ms) || ms < 60_000) return t("chatWords.now");
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return t("chatWords.minutesAgo", { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? t("chatWords.hourAgo", { n: hours }) : t("chatWords.hoursAgo", { n: hours });
  const days = Math.round(hours / 24);
  if (days === 1) return t("chatWords.yesterday");
  if (days < 30) return t("chatWords.daysAgo", { n: days });
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** The line under the box: the first two shapes the engine lists and a plan, in plain words. */
export function helpLine(commands: readonly ChatCommand[], formats: readonly FormatDescriptor[]): string {
  const shapes = commands
    .filter((c) => c.group === "make" && c.format)
    .slice(0, 2)
    .map((c) => {
      const f = findFormat(formats, c.format!);
      const word = f?.singular ?? f?.label ?? c.title;
      return /^[aeiou]/i.test(word) ? t("chatWords.anShape", { word }) : t("chatWords.aShape", { word });
    });
  const plan = commands.some((c) => c.group === "plan");
  const asked = [...shapes, ...(plan ? [t("chatWords.aPlan")] : [])];
  if (asked.length === 0) return t("chatWords.helpNone");
  const list = asked.length === 1 ? asked[0]! : t("chatWords.listOr", { list: asked.slice(0, -1).join(", "), last: asked.at(-1)! });
  return t("chatWords.help", { list });
}
