/**
 * A source's kind as people write it, keyed by the engine's kind ("pdf" is
 * "PDF"). A kind not listed shows as the engine sends it.
 */
const WORDS: Record<string, string> = {
  pdf: "PDF",
  youtube: "YouTube",
  spreadsheet: "Spreadsheet",
  web: "Web page",
  text: "Text",
  audio: "Audio",
  video: "Video",
  image: "Picture",
  podcast: "Podcast",
  email: "Email",
};

export function kindWord(kind: string): string {
  return WORDS[kind] ?? kind;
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
