/** What a call to a model or service reports to the usage log, and the fetch every call is made with. */
import type { MediaTask } from "./media";

export type ProviderTask = "planning" | "section" | "repair" | "youtube" | "research" | "longContext" | "chat";

export interface FetchLike {
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface AudioTranscription {
  text?: string;
  /** BCP-47 language tag when the provider reports one; surfaced in metadata. */
  language?: string;
  /** Optional provenance such as faster-whisper. */
  source?: string;
}

/**
 * One provider call, as seen by the usage log. Every adapter reports one event
 * per upstream request so per-item cost can be shown everywhere
 * (docs/DECISIONS.md #11: "show cost everywhere from day one").
 */
export interface UsageEvent {
  provider: string;
  model: string;
  task?: ProviderTask | "describeImage" | "transcribeAudio" | MediaTask;
  tokensIn?: number;
  tokensOut?: number;
  /** Estimated cost in USD when a price is known for the model; otherwise omitted. */
  usd?: number;
  latencyMs: number;
  ok: boolean;
  /**
   * Why a failed call failed. `timeout`: the engine stopped waiting, so the
   * provider may have produced (and billed) an answer nobody read; such a
   * call has no `usd` and totals count it as possibly unbilled cost.
   */
  error?: UsageError;
  /** Set by the caller that owns the job; adapters leave it undefined. */
  jobId?: string;
}

export type UsageError = "timeout" | "http" | "network" | "output";

export interface UsageSink {
  record(event: UsageEvent): void | Promise<void>;
}

/** USD per one million tokens for a model id. */
export interface ModelPrice {
  inputPerMillion: number;
  outputPerMillion: number;
  /** ISO date (YYYY-MM-DD) from which this price applies; absent means always. */
  effectiveFrom?: string;
}

/**
 * Model id → its price, or a schedule of prices when the list price changes
 * on a known date. A model missing from the table is unpriced: its calls are
 * recorded with no `usd` and counted as unpriced, never as $0.
 */
export type PriceTable = Record<string, ModelPrice | ModelPrice[]>;
