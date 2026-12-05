import type { ExtractionStatus, Source } from "../api/types";
import type { Tone } from "../screens/planStatus";
import { t } from "../strings";

export function extractionText(status: ExtractionStatus | undefined): { text: string; tone: Tone } {
  switch (status) {
    case "ready":
      return { text: t("sourceKind.ready"), tone: "done" };
    case "pending":
      return { text: t("sourceKind.waiting"), tone: "idle" };
    case "extracting":
      return { text: t("sourceKind.reading"), tone: "run" };
    case "failed":
      return { text: t("sourceKind.couldNotRead"), tone: "fail" };
    default:
      return { text: t("sourceKind.unknown"), tone: "idle" };
  }
}

/**
 * A quiet mark for a source that was read only in part, or of which only a
 * title and description could be read; undefined when it was read whole (or
 * not yet). Its plain `limitations` say the rest.
 */
export function readMark(source: Pick<Source, "status" | "accessLevel">): string | undefined {
  if (source.status !== "ready") return undefined;
  if (source.accessLevel === "partial") return t("sourceKind.partlyRead");
  if (source.accessLevel === "metadata") return t("sourceKind.titleOnly");
  return undefined;
}
