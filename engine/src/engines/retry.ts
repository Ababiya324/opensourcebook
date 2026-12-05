/**
 * Retries and the error engines throw, shared by every engine.
 */
import type { SchemaError } from "../cards/blocks";


export class PipelineError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly validationErrors?: SchemaError[],
  ) {
    super(message);
    this.name = "PipelineError";
  }
}

export function isRetryablePipelineError(error: unknown): boolean {
  if (!(error instanceof PipelineError)) return true;
  // EMPTY_STRUCTURE stays retryable: a section-less plan or an all-sections
  // failure is probabilistic model/provider behaviour, not a deterministic
  // defect like a schema or URL violation — a later run can succeed.
  // A source with no text, or settings the engine cannot use, will be the same next time.
  return !["VALIDATION_FAILED", "INVALID_SECTION_OUTPUT", "INVALID_BLUEPRINT", "NO_SOURCE_TEXT", "INVALID_SETTINGS"].includes(error.code);
}
