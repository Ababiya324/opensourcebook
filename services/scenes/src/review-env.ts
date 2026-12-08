/**
 * The service's own setting for the fresh viewer (src/review.ts), read from the environment. Off unless turned on:
 * SCENES_REVIEW=on (or 1, true, yes) turns it on for every video that does not say; a request's own `review` wins.
 * Its model and effort are the video's unless SCENES_REVIEW_MODEL / SCENES_REVIEW_EFFORT name others.
 */
export function reviewFromEnv(env: Record<string, string | undefined>): { on: boolean; model?: string; effort?: string } {
  const raw = env.SCENES_REVIEW?.trim();
  const model = env.SCENES_REVIEW_MODEL?.trim();
  const effort = env.SCENES_REVIEW_EFFORT?.trim();
  return { on: !!raw && /^(on|1|true|yes)$/i.test(raw), ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
}
