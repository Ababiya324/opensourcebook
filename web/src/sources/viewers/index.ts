/**
 * The source viewers: how the reader shows a source beyond its text, one
 * entry each. The reader asks `viewerFor` and never names a format; a new
 * viewer is one file here and one entry in `SOURCE_VIEWERS`. The first
 * entry that matches a source shows it, so a narrower match goes first.
 * `SourceViews.tsx` draws the one picked around the text.
 */
import { ChatViewer } from "./ChatViewer";
import { looksLikeChatTranscript } from "./chatTranscript";
import { ImageViewer } from "./ImageViewer";
import { MediaViewer } from "./MediaViewer";
import { PdfViewer } from "./PdfViewer";
import { TableViewer } from "./TableViewer";
import { YoutubeViewer } from "./YoutubeViewer";
import { readTables } from "./tables";
import type { SourceViewer, ViewerContext } from "./types";
import { youtubeId } from "./youtube";

export type { AboveTextViewer, SourcePlayer, SourceViewer, TabsViewer, ViewerContext, ViewerProps } from "./types";

/** The types a table file is stored as: CSV, TSV, and the spreadsheet formats. */
const TABLE_TYPES = /^text\/(csv|tab-separated-values)$|spreadsheet|ms-excel/;
/** A table file by its name, for a file of a linked folder. */
const TABLE_NAMES = /\.(csv|tsv|xlsx|xls|ods)$/i;

export const SOURCE_VIEWERS: readonly SourceViewer[] = [
  {
    id: "youtube",
    mode: "above-text",
    seeks: true,
    matches: (c) => youtubeId(c.source.url) !== undefined,
    View: YoutubeViewer,
  },
  {
    id: "pdf",
    mode: "tabs",
    label: "PDF",
    matches: (c) => c.fileUrl !== undefined && (c.source.kind === "pdf" || c.fileType === "application/pdf"),
    View: PdfViewer,
  },
  {
    id: "table",
    mode: "tabs",
    label: "Table",
    matches: (c) => (c.source.kind === "spreadsheet" || TABLE_TYPES.test(c.fileType ?? "") || TABLE_NAMES.test(c.source.filePath ?? "")) && readTables(c.text).length > 0,
    View: TableViewer,
  },
  {
    id: "image",
    mode: "above-text",
    matches: (c) => c.fileUrl !== undefined && (c.fileType?.startsWith("image/") ?? false),
    View: ImageViewer,
  },
  {
    id: "media",
    mode: "above-text",
    seeks: true,
    matches: (c) => c.fileUrl !== undefined && /^(audio|video)\//.test(c.fileType ?? ""),
    View: MediaViewer,
  },
  {
    id: "chat",
    mode: "tabs",
    label: "Conversation",
    // An uploaded file is a chat only once it is known not to be a recording, whose times would look like turns.
    matches: (c) => (c.fileUrl === undefined || c.fileType !== undefined) && looksLikeChatTranscript(c.source.title, c.source.kind, c.text),
    View: ChatViewer,
  },
];

/** The viewer that shows this source, from `viewers` (the registry by default); undefined when only its text is shown. */
export function viewerFor(ctx: ViewerContext, viewers: readonly SourceViewer[] = SOURCE_VIEWERS): SourceViewer | undefined {
  return viewers.find((v) => v.matches(ctx));
}
