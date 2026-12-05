/**
 * A reply the person's agent wrote, read as pieces and cites: every claim
 * cited at its passage with a quote the engine has checked word for word
 * (engine/docs/flashcards.md, "Cite"). The reply is written as blocks
 * (blocks.ts).
 */
import type { Cite } from "../cards/contract";
import { isRecord } from "../net";
import type { Passage } from "../sources/passages";
import { blockKinds, CiteBook, type BadQuote } from "./blocks";
import { say, type ReplyPiece } from "./pieces";
import type { SkillReply } from "./skills";

export interface ReadAnswer {
  reply: SkillReply;
  /** Cites that failed the check; `unknown` when the passage label is not one there is. */
  badQuotes: BadQuote[];
  /** Blocks that could not be read (a table row wider than its header, a list with no items). */
  problems: string[];
}

export interface ReadOptions {
  /**
   * Every cite must name a passage there is and quote its words exactly; one
   * that does not is dropped, not kept as a cite of the whole passage, and a
   * block left with none is marked `unchecked`. A reply with no block is
   * left empty instead of saying it could not be written.
   */
  strict?: boolean;
  /** Cites the reply already uses (earlier calls of the reply tool); new ones go after them. */
  cites?: readonly Cite[];
}

/**
 * The agent's reply as pieces and cites. `blocks` are read through the
 * block kinds (blocks.ts); `parts`, the older shape, read as paragraphs. An
 * unknown passage label is dropped; a quote not in its passage is reported,
 * and dropped from the cite, which still points at the passage.
 */
export function readAnswer(raw: unknown, passages: Passage[], options: ReadOptions = {}): ReadAnswer {
  const book = new CiteBook(passages, options.strict === true, options.cites);
  const read = blockKinds.read(rawBlocks(raw), book);
  const covered = isRecord(raw) && typeof raw.covered === "boolean" ? raw.covered : undefined;
  const pieces: ReplyPiece[] = [...(read.blocks as ReplyPiece[])];
  if (pieces.length === 0 && !options.strict) pieces.push(say("I couldn't put an answer together from the sources. Try asking again, or more narrowly."));
  return {
    reply: { pieces, ...(book.cites.length > 0 ? { cites: book.cites } : {}), ...(covered !== undefined ? { covered } : {}) },
    badQuotes: book.bad,
    problems: read.problems,
  };
}

/** The blocks as written: `blocks`, or the older `parts` (paragraphs), or one `text`. */
function rawBlocks(raw: unknown): unknown[] {
  if (!isRecord(raw)) return [];
  if (Array.isArray(raw.blocks)) return raw.blocks;
  if (Array.isArray(raw.parts)) return raw.parts.map((part) => (isRecord(part) && part.kind === undefined ? { ...part, kind: "paragraph" } : part));
  return typeof raw.text === "string" ? [{ kind: "paragraph", text: raw.text }] : [];
}
