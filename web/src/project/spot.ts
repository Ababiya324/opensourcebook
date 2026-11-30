/** A span of the source's text to show marked: a cited spot. */
export interface Spot {
  charStart: number;
  charEnd: number;
  quote?: string;
  /** The cite chip number the spot was opened from, drawn beside the marked words. */
  n?: number;
  /** The page the cite names, where the source's own view (a PDF) opens. */
  page?: number;
  /** Where in a recording the cite is, in milliseconds, where its player starts. */
  startMs?: number;
}

/** The span to mark: the quote inside the spot when it is there, else the spot. Undefined when the spot is outside the text. */
export function markSpan(text: string, spot: Spot): [number, number] | undefined {
  const start = Math.max(0, spot.charStart);
  const end = Math.min(text.length, spot.charEnd);
  if (end <= start) return undefined;
  if (spot.quote) {
    const at = text.slice(start, end).toLowerCase().indexOf(spot.quote.toLowerCase());
    if (at >= 0) return [start + at, start + at + spot.quote.length];
  }
  return [start, end];
}

/** The address's names a cited spot is kept under: `at=start-end`, `quote`, `n`, `page` and `ms`. */
export const SPOT_PARAMS = ["at", "quote", "n", "page", "ms"] as const;

/** Where a cite points, as its locator says it. */
export interface SpotLocator {
  charStart?: number;
  charEnd?: number;
  page?: number;
  startMs?: number;
}

/** Writes a cite's spot into the address, dropping what an earlier spot left there. */
export function writeSpot(params: URLSearchParams, at: SpotLocator | undefined, quote?: string, n?: number): void {
  for (const name of SPOT_PARAMS) params.delete(name);
  if (at?.charStart !== undefined && at.charEnd !== undefined) params.set("at", `${at.charStart}-${at.charEnd}`);
  if (quote) params.set("quote", quote);
  if (n !== undefined) params.set("n", String(n));
  if (at?.page !== undefined && at.page > 0) params.set("page", String(Math.floor(at.page)));
  if (at?.startMs !== undefined && at.startMs >= 0) params.set("ms", String(Math.floor(at.startMs)));
}

/** The cited spot an address names; undefined when it names none. */
export function readSpot(params: URLSearchParams): Spot | undefined {
  const m = /^(\d+)-(\d+)$/.exec(params.get("at") ?? "");
  const quote = params.get("quote");
  const whole = (name: string) => {
    const v = params.get(name);
    return v && /^\d+$/.test(v) ? Number(v) : undefined;
  };
  const n = whole("n");
  const page = whole("page");
  const startMs = whole("ms");
  const rest = { ...(n !== undefined ? { n } : {}), ...(page ? { page } : {}), ...(startMs !== undefined ? { startMs } : {}) };
  if (m) return { charStart: Number(m[1]), charEnd: Number(m[2]), ...(quote ? { quote } : {}), ...rest };
  // A cite that names only its words (a bit's cite) is found anywhere in the source.
  if (quote) return { charStart: 0, charEnd: Number.MAX_SAFE_INTEGER, quote, ...rest };
  // A cite that names only a page or a moment marks no words; the source's own view opens there.
  if (page || startMs !== undefined) return { charStart: 0, charEnd: 0, ...rest };
  return undefined;
}
