/**
 * The services whose links share one file, each by its own small reader: what a link points at and where its file
 * downloads from. A link one of them knows is read as the file it shares (`ladders/shared-file.ts`), never as the
 * service's viewer page. A new service is one reader file in `ladders/` and one line here.
 */
import { driveSharedLink } from "./ladders/drive";
import { dropboxLink } from "./ladders/dropbox";
import type { SharedFileLink } from "./ladders/shared-file";

export const SHARED_LINK_READERS: ReadonlyArray<(url: string) => SharedFileLink | undefined> = [driveSharedLink, dropboxLink];

/** The shared file a link points at, when one of the services knows it. */
export function sharedFileLink(url: string): SharedFileLink | undefined {
  for (const read of SHARED_LINK_READERS) {
    const link = read(url);
    if (link) return link;
  }
  return undefined;
}
