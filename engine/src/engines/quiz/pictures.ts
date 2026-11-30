/**
 * The pictures a quiz's sources hold, for the kinds of question that ask
 * about one (`usesPicture`): what the writer is shown, and what the check
 * holds a question's picture to (sources/pictures.ts lists them).
 */
import type { SourcePicture } from "../../sources/pictures";

export { sourcePictures, type SourcePicture } from "../../sources/pictures";

/** The pictures as lines a writer reads, or undefined when there are none. */
export function picturesNote(pictures: readonly SourcePicture[]): string | undefined {
  if (pictures.length === 0) return undefined;
  const lines = pictures.map((picture) => `- ${picture.url} from "${picture.source}"${picture.page !== undefined ? `, page ${picture.page}` : ""}${picture.caption ? `: ${picture.caption}` : ""}`);
  return `The sources' pictures (a question about a picture uses one of these exactly; you cannot see them, so only what the sources' text says about a picture is known):\n${lines.join("\n")}`;
}
