import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import type { OutputSummary, PlanView, Project, ProjectPicture } from "../api/types";
import { useApi, useFormats } from "../app/context";
import { ErrorNotice, LoadState } from "../app/Status";
import { useLoad } from "../app/useLoad";
import { Making } from "../design/Making";
import { Icon } from "../design/Icon";
import { PrimaryButton } from "../design/Buttons";
import { Empty } from "../design/ui";
import { RowMenu } from "../design/RowMenu";
import { DeleteProject } from "./DeleteProject";
import { DuplicateProject } from "./DuplicateProject";
import { NewProjectDialog } from "./NewProjectDialog";
import { ExampleCard, ProjectCardFace, ProjectCardFooter } from "./StartHere";
import { EXAMPLES } from "./examples";
import { makingNow } from "./planStatus";
import { bestMade, FACE_LOOKS_AT } from "./projectFace";
import { t } from "../strings";
import "./home.css";

interface ProjectSummary {
  project: Project;
  /** The thing made in it whose face stands for it (projectFace.ts). */
  best?: OutputSummary;
  /** With nothing made yet, the pictures its sources kept, for its face. */
  pictures?: ProjectPicture[];
  /** With nothing made yet, the kind of its first source, whose mark its face shows when no picture covers it. */
  firstKind?: string;
  sourceCount: number;
  madeCount: number;
  plans: PlanView[];
}

/**
 * The projects grid and nothing above it. Every project card is alike: a
 * picture (with a tag for Example, or the making line with its Stop), its name,
 * and a fixed footer showing source and made counts. Everything lives in a project
 * (docs/DECISIONS.md #46).
 */
export function Home() {
  const client = useApi();
  const [params, setParams] = useSearchParams();
  const search = (params.get("q") ?? "").trim();
  const [creating, setCreating] = useState(() => params.has("new"));

  const summaries = useLoad(async (): Promise<ProjectSummary[]> => {
    const projects = await client.all((q) => client.listProjects(q));
    return Promise.all(
      projects.map(async (project) => {
        const [made, counts, planList] = await Promise.all([
          client.projectOutputs(project.id, { limit: FACE_LOOKS_AT }),
          client.projectCounts(project.id).catch(() => undefined),
          client.listPlans(project.id).catch(() => []),
        ]);
        let sourceCount = counts?.sources;
        let madeCount = counts?.outputs;
        if (sourceCount === undefined || madeCount === undefined) {
          const [sources, outputs] = await Promise.all([
            client.all((q) => client.projectSources(project.id, q)).catch(() => []),
            client.all((q) => client.projectOutputs(project.id, q)).catch(() => []),
          ]);
          sourceCount = sources.length;
          madeCount = outputs.length;
        }
        const relevant = planList.filter((p) => p.status === "running" || (p.status === "done" && p.counts.done < p.counts.total));
        const loadedPlans = await Promise.all(relevant.map((p) => client.getPlan(p.id).catch(() => undefined)));
        const best = bestMade(made.rows);
        const pictures = best ? [] : await client.projectPictures(project.id).catch(() => []);
        const first = best ? undefined : (await client.projectSources(project.id, { limit: 1 }).catch(() => undefined))?.rows[0];
        return {
          project,
          ...(best ? { best } : {}),
          ...(pictures.length ? { pictures } : {}),
          ...(first ? { firstKind: first.kind } : {}),
          sourceCount,
          madeCount,
          plans: loadedPlans.filter((p): p is PlanView => p !== undefined),
        };
      }),
    );
  }, [client]);

  const hasRunning = (summaries.data ?? []).some((s) => s.plans.some((p) => p.plan.status === "running"));
  const reloadSummaries = summaries.reload;
  useEffect(() => {
    if (!hasRunning) return;
    const timer = window.setInterval(() => void reloadSummaries(), 10_000);
    return () => window.clearInterval(timer);
  }, [hasRunning, reloadSummaries]);

  const archived = useLoad(() => client.all((q) => client.listProjects({ ...q, archived: "only" })), [client]);
  const example = useLoad(() => (EXAMPLES[0] ? EXAMPLES[0].load() : Promise.resolve(undefined)), []);

  const list = summaries.data ?? [];
  const firstTime = summaries.data !== undefined && list.length === 0 && archived.data !== undefined && archived.data.length === 0;
  const visible = search ? list.filter((s) => s.project.title.toLowerCase().includes(search.toLowerCase())) : list;
  const exampleMatches = firstTime && Boolean(EXAMPLES[0]) && (!search || Boolean(example.data?.project.title.toLowerCase().includes(search.toLowerCase())));
  // What the last delete took, said once under the list (the list itself may be gone with it).
  const arrived = useLocation().state as { said?: string } | null;
  const [gone, setGone] = useState<string | undefined>(typeof arrived?.said === "string" ? arrived.said : undefined);

  function clearSearch() {
    const nextParams = new URLSearchParams(params);
    nextParams.delete("q");
    setParams(nextParams, { replace: true });
  }

  function closeCreate() {
    setCreating(false);
    if (params.has("new")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("new");
      setParams(nextParams, { replace: true });
    }
  }

  function reloadAll() {
    void summaries.reload();
    void archived.reload();
  }

  return (
    <>
      <div className="home-head">
        <h1>{t("home.projects")}</h1>
        <PrimaryButton icon="plus" onClick={() => setCreating(true)}>
          {t("home.newProject")}
        </PrimaryButton>
      </div>
      <LoadState loading={summaries.loading && !summaries.data} error={summaries.error} what={t("home.what")} onRetry={() => void summaries.reload()} />
      {search && summaries.data && visible.length === 0 && !exampleMatches ? (
        <Empty title={t("home.noMatch", { search })}>
          {t("home.tryFewer")}{" "}
          <button className="link" type="button" onClick={clearSearch}>
            {t("home.clearSearch")}
          </button>
          .
        </Empty>
      ) : (
        summaries.data && (
          <div className="grid">
            {firstTime && <ExampleCard {...(example.data ? { bundle: example.data } : {})} filter={search} />}
            {visible.map((summary) => (
              <ProjectCard key={summary.project.id} summary={summary} onChange={reloadAll} onDeleted={setGone} />
            ))}
          </div>
        )
      )}
      {!search && archived.data && archived.data.length > 0 && (
        <Archived projects={archived.data} onChange={reloadAll} onDeleted={setGone} />
      )}
      {gone && (
        <p className="gone-note" role="status">
          {gone}
        </p>
      )}
      {creating && <NewProjectDialog onClose={closeCreate} projects={list.map((s) => s.project)} />}
    </>
  );
}

/** A project card: picture with tags, name, and fixed counts footer; its menu renames, duplicates, archives or deletes it. */
function ProjectCard({ summary, onChange, onDeleted }: { summary: ProjectSummary; onChange: () => void; onDeleted: (said: string | undefined) => void }) {
  const client = useApi();
  const formats = useFormats();
  const { project, best, pictures, firstKind, sourceCount, madeCount, plans } = summary;
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const navigate = useNavigate();
  const [title, setTitle] = useState(project.title);
  const [error, setError] = useState<unknown>();

  const making = makingNow(plans, formats);
  const narrow = useNarrow();

  async function act(run: () => Promise<unknown>) {
    setError(undefined);
    try {
      await run();
      setRenaming(false);
      onChange();
    } catch (e) {
      setError(e);
    }
  }
  function rename(e: FormEvent) {
    e.preventDefault();
    if (title.trim() && title.trim() !== project.title) void act(() => client.updateProject(project.id, { title: title.trim() }));
    else setRenaming(false);
  }

  if (renaming)
    return (
      <form className="card pc renaming" onSubmit={rename}>
        <input
          className="ipt"
          autoFocus
          aria-label={t("home.projectTitle")}
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && (setTitle(project.title), setRenaming(false))}
        />
        <span className="acts">
          <button className="mini go" type="submit">
            {t("home.save")}
          </button>
          <button className="mini" type="button" onClick={() => (setTitle(project.title), setRenaming(false))}>
            {t("home.cancel")}
          </button>
        </span>
        <ErrorNotice error={error} />
      </form>
    );
  return (
    <div className="pcw">
      <Link className="card pc" to={`/projects/${project.id}`}>
        <ProjectCardFace
          {...(best ? { best } : {})}
          {...(pictures ? { pictures } : {})}
          {...(firstKind ? { firstKind } : {})}
          title={project.title}
          seed={project.id}
          formats={formats}
          example={project.settings.example !== undefined}
        />
        <div className="pbody">
          <h3 title={project.title}>{project.title}</h3>
          <ProjectCardFooter sources={sourceCount} made={madeCount} {...(project.folder ? { folder: project.folder } : {})} />
        </div>
      </Link>
      {making && (
        <span className="ptags live">
          <Making
            look="tag"
            state={making.waiting ? "waiting" : "making"}
            text={makingText(making, narrow)}
            onStop={() => void act(() => client.cancel(making.planId))}
          />
        </span>
      )}
      <RowMenu
        className="pmenu"
        name={project.title}
        items={[
          { label: t("home.rename"), run: () => setRenaming(true) },
          { label: t("duplicateProject.menu"), run: () => setDuplicating(true) },
          { label: t("home.archive"), note: t("home.keepsEverything"), run: () => void act(() => client.archiveProject(project.id)) },
          { label: t("home.deleteMenu"), danger: true, run: () => (onDeleted(undefined), setDeleting(true)) },
        ]}
      />
      <ErrorNotice error={error} />
      {duplicating && <DuplicateProject project={project} onCancel={() => setDuplicating(false)} onDone={(made) => navigate(`/projects/${made.project.id}`)} />}
      {deleting && (
        <DeleteProject
          project={project}
          onCancel={() => setDeleting(false)}
          onArchived={() => {
            setDeleting(false);
            onChange();
          }}
          onDone={(said) => {
            setDeleting(false);
            onDeleted(said);
            onChange();
          }}
        />
      )}
    </div>
  );
}

/** The words of the making tag: "Making video · 4 min"; on a phone only the minutes ("4 min"), or "Making" when none are known. */
function makingText(m: { what?: string; waiting: boolean; minutes?: number }, narrow: boolean): string {
  const left = m.minutes !== undefined ? t("home.minutes", { n: m.minutes }) : undefined;
  if (narrow) return left ?? (m.waiting ? t("home.waiting") : t("home.making"));
  const head = m.what ? t(m.waiting ? "home.waitingWhat" : "home.makingWhat", { what: m.what }) : m.waiting ? t("home.waiting") : t("home.making");
  return left ? `${head} · ${left}` : head;
}

const NARROW = "(max-width: 640px)";
/** Whether the window is phone width, so a card keeps its tag short. */
function useNarrow(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia?.(NARROW);
      query?.addEventListener?.("change", notify);
      return () => query?.removeEventListener?.("change", notify);
    },
    () => window.matchMedia?.(NARROW).matches ?? false,
    () => false,
  );
}

/**
 * Archived projects, folded under one quiet line; each opens, comes back with
 * Restore, or is deleted for good. Archive is the everyday way to put one
 * away, so deleting is offered only here.
 */
function Archived({ projects, onChange, onDeleted }: { projects: Project[]; onChange: () => void; onDeleted: (said: string | undefined) => void }) {
  const client = useApi();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<unknown>();
  const [deleting, setDeleting] = useState<Project>();
  async function restore(id: string) {
    setError(undefined);
    try {
      await client.unarchiveProject(id);
      onChange();
    } catch (e) {
      setError(e);
    }
  }
  return (
    <section className="archived" aria-label={t("home.archivedProjects")}>
      <button className="link" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t("home.archived", { n: projects.length })}
        <Icon name={open ? "up" : "down"} />
      </button>
      {open && (
        <ul>
          {projects.map((p) => (
            <li key={p.id}>
              <Link to={`/projects/${p.id}`}>{p.title}</Link>
              <button className="mini" type="button" onClick={() => void restore(p.id)}>
                {t("home.restore")}
              </button>
              <button className="mini quietdanger" type="button" aria-label={t("home.deleteNamed", { title: p.title })} onClick={() => (onDeleted(undefined), setDeleting(p))}>
                {t("home.deleteMenu")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <ErrorNotice error={error} />
      {deleting && (
        <DeleteProject
          project={deleting}
          archived
          onCancel={() => setDeleting(undefined)}
          onDone={(said) => {
            setDeleting(undefined);
            onDeleted(said);
            onChange();
          }}
        />
      )}
    </section>
  );
}
