import type { ComponentType, RefObject } from "react";
import type { SourceDetail } from "../../api/types";

/**
 * What a viewer is given to decide whether it shows a source, and to show
 * it: the source, what reading it found, and the file it came as.
 */
export interface ViewerContext {
  source: SourceDetail["source"];
  extraction: SourceDetail["extraction"];
  /** The text read from it, as the reader shows it ("" when none). */
  text: string;
  /** The source's own uploaded file, through the proxy; absent for a link or pasted text. */
  fileUrl?: string;
  /** The type the file was stored as (`image/png`), once it is known; the reader asks for it only when no viewer matched without it. */
  fileType?: string;
  /** The page a cite names, where a paged view opens. */
  page?: number;
  /** Where in a recording a cite is, in milliseconds, where a player starts. */
  startMs?: number;
  /** The words a cite quotes, which a paged view finds on its page and marks. */
  quote?: string;
}

/** A player a viewer draws, which a time in the source's text moves. */
export interface SourcePlayer {
  seek(seconds: number): void;
}

export interface ViewerProps extends ViewerContext {
  /** Filled by a viewer that plays (`seeks`), so the times in the text below it move its player. */
  player: RefObject<SourcePlayer | null>;
  /** Told where a player is, in seconds, as it plays, so the transcript below marks the line being said. */
  onTime?: (seconds: number) => void;
  /** The project's sources, which a note's `[[link]]` is matched against by title. */
  sources?: ReadonlyArray<{ id: string; title: string }>;
  /** Opens another source of the project (a note's `[[link]]` to it). */
  onOpenSource?: (id: string) => void;
}

interface ViewerBase {
  /** A short, stable name: `pdf`, `image`. */
  id: string;
  /** Whether it shows this source. The first viewer in the list that matches shows it. */
  matches(ctx: ViewerContext): boolean;
  View: ComponentType<ViewerProps>;
  /** The icon the reader's header draws for a source this viewer shows (`design/icons.ts`), or how to pick it. */
  icon: string | ((ctx: ViewerContext) => string);
}

/**
 * Drawn above the source's text (a picture, a player). With `seeks`, the
 * times written in the text (`[01:23]`) move its player.
 */
export interface AboveTextViewer extends ViewerBase {
  mode: "above-text";
  seeks?: boolean;
}

/**
 * Drawn instead of the text, with a switch between the two (`label` and
 * Text). The text shows first when the source was opened at cited words, so
 * the mark is seen; otherwise this view does.
 */
export interface TabsViewer extends ViewerBase {
  mode: "tabs";
  /** Its side of the switch: "Page", "Table". */
  label: string;
  /** Its view already draws the text's maths and links, so Text shows the text as it was read. */
  drawsText?: boolean;
}

export type SourceViewer = AboveTextViewer | TabsViewer;
