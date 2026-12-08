/**
 * What a link's own server answered before it is added: a page that came back as not found (404, 410) or with a
 * server error (5xx) is not saved as if it were read until the person says to use it anyway. Only the server's
 * status code decides, never the page's words; any other answer, a working page (2xx) above all, says nothing.
 */
import { boundedFetch } from "../net";
import type { FetchLike } from "../types";

/** Asked when the page came back as not found. */
export const PAGE_NOT_FOUND = "This page came back as not found. Use it anyway?";
/** Asked when the page came back with a server error. */
export const PAGE_SERVER_ERROR = "This page came back with a server error. Use it anyway?";

/** Why a link is worth asking about before it is added, with the status its server gave. */
export interface PageWarning {
  code: "page_not_found" | "page_server_error";
  /** The HTTP status the server answered with. */
  status: number;
  message: string;
}

/** The warning a status calls for: 404 and 410 are not found, 500 to 599 a server error; anything else none. */
export function pageWarningFor(status: number | undefined): PageWarning | undefined {
  if (status === 404 || status === 410) return { code: "page_not_found", status, message: PAGE_NOT_FOUND };
  if (status !== undefined && status >= 500 && status <= 599) return { code: "page_server_error", status, message: PAGE_SERVER_ERROR };
  return undefined;
}

/**
 * The status the page's server answers a plain GET with, after redirects; undefined when it could not be asked
 * (no answer, a refused address, a timeout). The body is not read.
 */
export async function pageStatus(url: string, fetchImpl: FetchLike, timeoutMs: number): Promise<number | undefined> {
  const response = await boundedFetch(url, fetchImpl, { method: "GET", headers: { accept: "text/html,application/xhtml+xml,*/*" } }, timeoutMs);
  await response?.body?.cancel().catch(() => undefined);
  return response?.status;
}
