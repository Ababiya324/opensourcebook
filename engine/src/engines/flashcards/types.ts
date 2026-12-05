/**
 * The details of a set of flashcards read from its source before it is
 * written. The payload itself is `CardSet` in src/cards/contract.ts.
 */
import type { ByteType } from "../../cards/blocks";

export interface SetMetadata {
  type: ByteType;
  title: string;
  subtitle: string;
  sourceDomain?: string;
  author?: string;
  tags: string[];
  excerpt?: string;
  durationText?: string;
}
