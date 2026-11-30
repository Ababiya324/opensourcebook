import type { ViewerProps } from "./types";

/**
 * An uploaded PDF in the browser's own PDF view, in a frame on the reader,
 * opened at the page a cite names (`#page=N`).
 */
export function PdfViewer({ source, fileUrl, page }: ViewerProps) {
  if (!fileUrl) return null;
  const src = page ? `${fileUrl}#page=${page}` : fileUrl;
  // A new page is a new frame: a frame's PDF view does not follow a changed fragment everywhere.
  return <iframe key={src} className="vw-pdf" src={src} title={`${source.title}, PDF`} />;
}
