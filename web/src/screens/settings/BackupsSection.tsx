import { useId, useRef, useState } from "react";
import { errorText } from "../../api/errors";
import type { RestoreChoice, RestoreDone, RestoreProject, RestoreView, WeeklyBackup } from "../../api/types";
import { useApi } from "../../app/context";
import { Confirm } from "../../app/Confirm";
import { ErrorNotice } from "../../app/Status";
import { useThisComputer } from "../../app/thisComputer";
import { useLoad } from "../../app/useLoad";
import { Switch } from "../../design/ui";
import { SectionHead } from "./SectionHead";
import { t, type StringKey } from "../../strings";
import "./backups.css";

const CHOICES = (): ReadonlyArray<{ value: RestoreChoice; label: string }> => [
  { value: "keep-both", label: t("backups.keepBoth") },
  { value: "replace", label: t("backups.replace") },
  { value: "skip", label: t("backups.skip") },
];

function plural(n: number, one: StringKey, many: StringKey): string {
  return t(n === 1 ? one : many, { n });
}

/** What a project of a backup holds, in a few words. */
function holds(p: RestoreProject): string {
  const parts = [plural(p.sources, "backups.sourceOne", "backups.sourceMany"), plural(p.chats, "backups.chatOne", "backups.chatMany"), t("backups.made", { n: p.outputs })];
  return `${parts.join(", ")}${p.archived ? t("backups.archivedTail") : ""}`;
}

/** How many backups the weekly one may keep, as offered here. */
const KEEP_CHOICES = [1, 2, 3, 4, 6, 8, 12];

/**
 * The weekly backup: the launcher saves one into the library's Backups folder every week, keeping the newest few. Off
 * until the person turns it on, since each holds every video made and goes into their own folder.
 */
function WeeklyRow() {
  const client = useApi();
  const weekly = useLoad(() => client.weeklyBackup(), [client]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function change(work: () => Promise<WeeklyBackup>) {
    setBusy(true);
    setError(undefined);
    try {
      weekly.set(await work());
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const w = weekly.data;
  const keepChoices = w && !KEEP_CHOICES.includes(w.keep) ? [...KEEP_CHOICES, w.keep].sort((a, b) => a - b) : KEEP_CHOICES;
  return (
    <section className="sx-arow" aria-label={t("backups.everyWeek")}>
      <span className="bk-weekly">
        <b>{t("backups.backUpWeekly")}</b>
        {w && <Switch checked={w.on} label={t("backups.backUpWeekly")} disabled={busy} onChange={(on) => void change(() => client.setWeeklyBackup(on))} />}
      </span>
      {!w ? (
        <p>{weekly.error !== undefined ? errorText(weekly.error) : "…"}</p>
      ) : (
        <>
          <p>
            {t("backups.savesIn")} <code>{w.folder}</code> {t("backups.savesInRest")}
          </p>
          <label className="bk-keep">
            {t("backups.keepNewest")}
            <select value={w.keep} disabled={busy} onChange={(e) => void change(() => client.keepBackups(Number(e.target.value)))}>
              {keepChoices.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            {w.keep === 1 ? t("backups.keepTailOne") : t("backups.keepTailMany")}
          </label>
          <p>{w.saving ? t("backups.backingUpNow") : w.last ? t("backups.lastBackup", { date: new Date(w.last).toLocaleString() }) : t("backups.lastBackupNone")}</p>
          {w.failed && <p role="alert">{t("backups.lastTryFailed", { date: new Date(w.failed.at).toLocaleString(), message: w.failed.message })}</p>}
        </>
      )}
      <ErrorNotice error={error} />
    </section>
  );
}

/**
 * Settings › Backups: every project in one file, the files of what was made in it too, and back. Only the browser on
 * this computer backs up or restores. Restoring adds the projects that are not here; for one that is, the person
 * chooses to keep both or to replace the one here, and nothing is written until every such project has a choice.
 */
export function BackupsSection() {
  const heading = useId();
  const client = useApi();
  const here = useThisComputer();
  const input = useRef<HTMLInputElement>(null);
  const [restore, setRestore] = useState<RestoreView>();
  const [choices, setChoices] = useState<Record<string, RestoreChoice>>({});
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<RestoreDone>();
  const [error, setError] = useState<unknown>();

  async function run<T>(work: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError(undefined);
    try {
      return await work();
    } catch (e) {
      setError(e);
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  function choose(id: string, choice: RestoreChoice | undefined) {
    const next = { ...choices };
    if (choice) next[id] = choice;
    else delete next[id];
    setChoices(next);
  }

  async function chosen(file: File | undefined) {
    if (!file) return;
    setDone(undefined);
    const view = await run(() => client.startRestore(file));
    if (input.current) input.current.value = "";
    if (!view) return;
    setRestore(view);
    setChoices({});
  }

  async function cancel() {
    const id = restore?.id;
    setRestore(undefined);
    setAsking(false);
    if (id) await client.cancelRestore(id).catch(() => undefined);
  }

  async function finish() {
    if (!restore) return;
    setAsking(false);
    const answer = await run(() => client.finishRestore(restore.id, choices));
    if (!answer) return;
    setDone(answer);
    setRestore(undefined);
  }

  const already = restore?.projects.filter((p) => p.here) ?? [];
  const unchosen = already.filter((p) => !choices[p.id]);
  const replacing = already.filter((p) => choices[p.id] === "replace");
  const restoring = restore ? restore.projects.filter((p) => choices[p.id] !== "skip").length : 0;
  const linked = restore?.projects.filter((p) => p.linkedFiles > 0) ?? [];

  return (
    <section className="sx-sec" aria-labelledby={heading}>
      <SectionHead id={heading} title={t("settings.backups")}>
        {t("backups.lead")}
      </SectionHead>
      <div className="card sx-rows">
        <section className="sx-arow" aria-label={t("backups.backUp")}>
          <b>{t("backups.backUpEvery")}</b>
          {here ? (
            <>
              <p>{t("backups.backUpBody")}</p>
              <a className="btn" href={client.backupUrl()} download>
                {t("backups.backUpNow")}
              </a>
            </>
          ) : (
            <p>{t("backups.onlyHere")}</p>
          )}
        </section>
        {here && <WeeklyRow />}
        {here && (
          <section className="sx-arow" aria-label={t("backups.restore")}>
            <b>{t("backups.restoreFrom")}</b>
            <p>{t("backups.restoreBody")}</p>
            {!restore && (
              <label className={`btn ghost bk-pick${busy ? " is-busy" : ""}`}>
                {busy ? t("backups.reading") : t("backups.chooseFile")}
                <input ref={input} className="sr-only" type="file" accept=".zip,application/zip" disabled={busy} onChange={(e) => void chosen(e.target.files?.[0])} />
              </label>
            )}
            {restore && (
              <div className="bk-restore">
                <p>
                  {t("backups.madeWith", { date: new Date(restore.madeAt).toLocaleString(), projects: plural(restore.projects.length, "backups.projectOne", "backups.projectMany") })}
                </p>
                <ul className="bk-list">
                  {restore.projects.map((p) => (
                    <li key={p.id}>
                      <div className="bk-name">
                        <b>{p.title}</b>
                        <span>{holds(p)}</span>
                        {p.here && <span className="bk-here">{p.here.title !== p.title ? t("backups.haveAlreadyAs", { title: p.here.title }) : t("backups.haveAlready")}</span>}
                      </div>
                      {p.here ? (
                        <div className="seg" role="group" aria-label={t("backups.whatToDo", { title: p.title })}>
                          {CHOICES().map((c) => (
                            <button key={c.value} type="button" aria-pressed={choices[p.id] === c.value} onClick={() => choose(p.id, c.value)}>
                              {c.label}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <label className="bk-take">
                          <input type="checkbox" checked={choices[p.id] !== "skip"} onChange={(e) => choose(p.id, e.target.checked ? undefined : "skip")} />
                          {t("backups.restore")}
                        </label>
                      )}
                    </li>
                  ))}
                </ul>
                {linked.length > 0 && <p>{t("backups.linkedFiles", { files: plural(linked.reduce((n, p) => n + p.linkedFiles, 0), "backups.fileOne", "backups.fileMany") })}</p>}
                {unchosen.length > 0 && <p className="bk-ask">{t("backups.chooseFor", { projects: plural(unchosen.length, "backups.projectOne", "backups.projectMany") })}</p>}
                <span className="fl-acts">
                  <button className="btn solid" type="button" disabled={busy || unchosen.length > 0 || restoring === 0} onClick={() => (replacing.length ? setAsking(true) : void finish())}>
                    {busy ? t("backups.restoring") : t("backups.restoreN", { projects: plural(restoring, "backups.projectOne", "backups.projectMany") })}
                  </button>
                  <button className="btn ghost" type="button" disabled={busy} onClick={() => void cancel()}>
                    {t("backups.cancel")}
                  </button>
                </span>
              </div>
            )}
            {done && (
              <div className="bk-done" role="status">
                <p>
                  {done.skipped.length
                    ? t("backups.restoredSkipped", { projects: plural(done.restored.length, "backups.projectOne", "backups.projectMany"), n: done.skipped.length })
                    : t("backups.restored", { projects: plural(done.restored.length, "backups.projectOne", "backups.projectMany") })}
                </p>
                <ul>
                  {done.restored.map((r) => (
                    <li key={r.projectId}>
                      <a href={`/projects/${encodeURIComponent(r.projectId)}`}>{r.title}</a>
                      {r.as === "copy" ? t("backups.asCopy") : r.as === "replaced" ? t("backups.asReplaced") : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <ErrorNotice error={error} />
          </section>
        )}
      </div>
      {asking && (
        <Confirm title={t("backups.replaceTitle", { projects: plural(replacing.length, "backups.projectOne", "backups.projectMany") })} action={t("backups.replace")} busy={busy} onConfirm={() => void finish()} onCancel={() => setAsking(false)}>
          <p>{t("backups.replaceBody")}</p>
          <ul>
            {replacing.map((p) => (
              <li key={p.id}>{p.here?.title ?? p.title}</li>
            ))}
          </ul>
        </Confirm>
      )}
    </section>
  );
}
