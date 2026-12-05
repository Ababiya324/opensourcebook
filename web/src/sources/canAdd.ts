import { t } from "../strings";

/** The one line under a drop area: what sources can be. */
export const canAddLine = (): string => t("canAdd.line");

/** Everything a source can be, in four groups. Kept to what the engine reads (CHANGES.md, docs/ROADMAP.md). */
export const canAdd = (): ReadonlyArray<{ title: string; items: string }> => [
  { title: t("canAdd.docsTitle"), items: t("canAdd.docsItems") },
  { title: t("canAdd.notesTitle"), items: t("canAdd.notesItems") },
  { title: t("canAdd.papersTitle"), items: t("canAdd.papersItems") },
  { title: t("canAdd.webTitle"), items: t("canAdd.webItems") },
];
