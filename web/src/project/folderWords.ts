import type { FolderCheck } from "../api/types";
import { t } from "../strings";

/** What a look at the folder found, in one line. */
export function foundWords(found: FolderCheck): string {
  const parts = [
    found.added.length ? t("folderWords.added", { n: found.added.length }) : "",
    found.changed.length ? t("folderWords.changed", { n: found.changed.length }) : "",
    found.missing.length ? t("folderWords.missing", { n: found.missing.length }) : "",
    found.failed.length ? t("folderWords.failed", { n: found.failed.length }) : "",
  ].filter(Boolean);
  const said = parts.length ? t("folderWords.said", { parts: parts.join(", ") }) : t("folderWords.nothing");
  return found.more ? t("folderWords.more", { said }) : said;
}
