import type { Verdict } from "../api/types";
import { t } from "../strings";

/**
 * The groups of a teach-back (engine/docs/api.md, "Reply blocks"), in the
 * order shown, each with its heading and the mark beside its points. The
 * headings are the engine's own words for the block's plain `text`.
 */
export const VERDICT_GROUPS: ReadonlyArray<{ verdict: Verdict; heading: string; mark: string }> = [
  { verdict: "right", get heading() { return t("teachBack.headingRight"); }, mark: "✓" },
  { verdict: "missing", get heading() { return t("teachBack.headingMissing"); }, mark: "+" },
  { verdict: "wrong", get heading() { return t("teachBack.headingWrong"); }, mark: "✗" },
];
