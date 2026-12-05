import { t, type StringKey } from "../strings";

/**
 * A source's kind as people write it, keyed by the engine's kind ("pdf" is
 * "PDF"). A kind not listed shows as the engine sends it.
 */
const WORDS: Record<string, StringKey> = {
  pdf: "sourceKind.pdf",
  youtube: "sourceKind.youtube",
  spreadsheet: "sourceKind.spreadsheet",
  web: "sourceKind.web",
  text: "sourceKind.text",
  audio: "sourceKind.audio",
  video: "sourceKind.video",
  image: "sourceKind.image",
  podcast: "sourceKind.podcast",
  email: "sourceKind.email",
};

export function kindWord(kind: string): string {
  const key = WORDS[kind];
  return key ? t(key) : kind;
}

/** The icon a source's kind is drawn with in the reader's header; a kind not listed is a page. */
const ICONS: Record<string, string> = {
  pdf: "page",
  youtube: "video",
  video: "video",
  audio: "listen",
  podcast: "listen",
  image: "photo",
  spreadsheet: "table",
  web: "link",
  social: "chat",
  email: "mail",
  text: "note",
};

export function kindIcon(kind: string): string {
  return ICONS[kind] ?? "page";
}
