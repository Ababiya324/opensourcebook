/**
 * Shared fetch / URL / error-classification helpers. The August engine carried
 * eight private copies of `boundedFetch` and `hostname`; every module now
 * imports from here so a fix lands once.
 */
import type { FetchLike } from "./types/provider";

/** Fetch with a hard timeout. Resolves `undefined` on any failure instead of throwing. */
export async function boundedFetch(
  url: string,
  fetchImpl: FetchLike,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response | undefined> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
}

export function isHTTPURL(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function hostname(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value).hostname;
  } catch {
    return undefined;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Hex SHA-256 of bytes, or of a string's UTF-8 encoding. */
export async function sha256Hex(value: ArrayBuffer | string): Promise<string> {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function errorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

/**
 * Why a provider refused the account, in plain words, when it did: 402 is
 * out of credit, 401 and 403 a refused key. Undefined for anything else.
 * A retry cannot change either, so nothing retries or redelivers it.
 */
export function accountProblem(error: unknown): string | undefined {
  const refusal = accountRefusal(error);
  if (!refusal) return undefined;
  const name = error instanceof Error ? error.name.replace(/ProviderError$/, "") : "";
  const provider = name && name !== "Error" ? `The ${name}` : "The model";
  return refusal === "outOfCredit"
    ? `${provider} account is out of credit, so no model could be called. Add credit or set another provider, then try again.`
    : `${provider} key was refused, so no model could be called. Check the key, then try again.`;
}

/** How the model account refused a call: out of credit (402) or the key refused (401, 403). Undefined for any other error. */
export function accountRefusal(error: unknown): "outOfCredit" | "keyRefused" | undefined {
  const status = errorStatus(error);
  if (status === 402) return "outOfCredit";
  if (status === 401 || status === 403) return "keyRefused";
  return undefined;
}

/** True when retrying cannot help: a refused account, or an error that says it is final (`retryable: false`). */
export function isFinalProviderError(error: unknown): boolean {
  if (accountProblem(error) !== undefined) return true;
  return Boolean(error && typeof error === "object" && (error as { retryable?: unknown }).retryable === false);
}
