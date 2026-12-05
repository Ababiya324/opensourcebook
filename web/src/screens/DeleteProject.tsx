import { useState } from "react";
import type { Project, ProjectCounts } from "../api/types";
import { isApiError } from "../api/errors";
import { useApi } from "../app/context";
import { Confirm } from "../app/Confirm";
import { useLoad } from "../app/useLoad";
import { t } from "../strings";

/** "3 sources, 5 made things and 2 chats": what a project holds, zeros left out. */
function countsText(counts: ProjectCounts): string {
  const parts = [
    [counts.sources, "deleteProject.sourceOne", "deleteProject.sourceMany"],
    [counts.outputs, "deleteProject.madeThingOne", "deleteProject.madeThingMany"],
    [counts.chats, "deleteProject.chatOne", "deleteProject.chatMany"],
    [counts.plans, "deleteProject.planOne", "deleteProject.planMany"],
  ] as const;
  const said = parts.filter(([n]) => n > 0).map(([n, one, many]) => t(n === 1 ? one : many, { n }));
  return said.length ? new Intl.ListFormat("en", { type: "conjunction" }).format(said) : "";
}

/**
 * Asks before a project is deleted for good, saying what goes with it, counted
 * before anything is touched. A live project can be archived instead, right
 * from the question; an archived one is already put away.
 */
export function DeleteProject({
  project,
  archived,
  onCancel,
  onDone,
  onArchived,
}: {
  project: Project;
  archived?: boolean;
  onCancel: () => void;
  onDone: (said: string) => void;
  /** The project was archived from the question instead. */
  onArchived?: (project: Project) => void;
}) {
  const client = useApi();
  const counts = useLoad(() => client.projectCounts(project.id), [client, project.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  async function remove() {
    setBusy(true);
    setError(undefined);
    try {
      const r = await client.deleteProject(project.id);
      const what = countsText(r.deleted);
      onDone(what ? t("deleteProject.deletedWith", { title: project.title, what }) : t("deleteProject.deleted", { title: project.title }));
    } catch (e) {
      setBusy(false);
      setError(isApiError(e, "project_busy") ? new Error(t("deleteProject.busy")) : e);
    }
  }
  async function archive() {
    setBusy(true);
    setError(undefined);
    try {
      onArchived?.(await client.archiveProject(project.id));
    } catch (e) {
      setBusy(false);
      setError(e);
    }
  }
  const what = counts.data ? countsText(counts.data) : "";
  return (
    <Confirm
      title={t("deleteProject.title", { title: project.title })}
      action={t("deleteProject.delete")}
      {...(!archived && onArchived ? { alt: { label: t("deleteProject.archiveInstead"), onClick: () => void archive() } } : {})}
      busy={busy || counts.loading}
      error={error ?? counts.error}
      onConfirm={() => void remove()}
      onCancel={onCancel}
    >
      <p>
        {!counts.data
          ? t("deleteProject.counting")
          : what
            ? t("deleteProject.goForGood", { what, then: archived ? t("deleteProject.leaveArchived") : t("deleteProject.archiveKeeps") })
            : t("deleteProject.empty")}
      </p>
    </Confirm>
  );
}
