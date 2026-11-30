import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import type { Project } from "../api/types";
import { useApi } from "../app/context";
import { FolderField } from "../app/FolderField";
import { folderDialog } from "../app/folderDialog";
import { ErrorNotice } from "../app/Status";
import { useThisComputer } from "../app/thisComputer";
import { OutlineButton, PrimaryButton } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { Segmented, Switch } from "../design/ui";
import { AddingList, SourceAdder } from "../sources/SourceAdder";
import { useAddQueue } from "../sources/useAddQueue";
import { useNarrow } from "../sources/useNarrow";
import "../sources/sources.css";
import { folderTitle } from "./folderTitle";
import { finishProject } from "./startProject";

type Way = "folder" | "sources";
const WAYS: ReadonlyArray<{ value: Way; label: string }> = [
  { value: "sources", label: "Pick sources" },
  { value: "folder", label: "Open a folder" },
];

/** The way picked or used last, so New project opens on it next time. */
const WAY_KEY = "opensourcebook.newProjectWay";

function lastWay(): Way | undefined {
  try {
    const kept = window.localStorage.getItem(WAY_KEY);
    return kept === "folder" || kept === "sources" ? kept : undefined;
  } catch {
    return undefined;
  }
}

function keepWay(way: Way): void {
  try {
    window.localStorage.setItem(WAY_KEY, way);
  } catch {
    // Storage refused (a private window): it opens on Pick sources next time.
  }
}

const same = (a: string, b: string) => a.replace(/[\\/]+$/, "") === b.replace(/[\\/]+$/, "");

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Starts a new project, one of two ways, opening on the one used last (Pick
 * sources the first time). Pick sources: an optional name and the shared adder
 * (files, YouTube, Google Drive, GitHub, a paper, a link, pasted text); nothing
 * is needed, and a blank name is taken from the first source. Open a folder (on
 * this computer only, never a paired phone): a folder whose files become the
 * sources, read where they are; the name comes from the folder, and Keep in
 * sync (on at first) leaves the project linked so it follows the folder, while
 * off reads the files once and unlinks. On a phone it rises from the bottom as
 * a sheet.
 */
export function NewProjectDialog({ onClose, projects = [] }: { onClose: () => void; projects?: readonly Project[] }) {
  const client = useApi();
  const navigate = useNavigate();
  const narrow = useNarrow();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const queue = useAddQueue(client);
  const here = useThisComputer();
  const [picked, setPicked] = useState<Way | undefined>(lastWay);
  // A paired phone has no folders here, so it only ever picks sources.
  const way: Way = here ? (picked ?? "sources") : "sources";
  const pickWay = (next: Way) => {
    setPicked(next);
    keepWay(next);
  };

  const [title, setTitle] = useState("");
  const [folder, setFolder] = useState<string>();
  const [sync, setSync] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const latest = useRef({ busy, onClose });
  useEffect(() => {
    latest.current = { busy, onClose };
  });

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    nameRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!latest.current.busy) {
          e.preventDefault();
          latest.current.onClose();
        }
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const list = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => !el.hasAttribute("hidden") && !el.closest("[hidden]"),
      );
      if (list.length === 0) {
        e.preventDefault();
        return;
      }
      const first = list[0]!;
      const last = list[list.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (!active || !dialogRef.current.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  // Switching ways swaps the fields: focus that was in one that went lands on the first of the new ones.
  useEffect(() => {
    const box = dialogRef.current;
    if (!box || box.contains(document.activeElement)) return;
    box.querySelector<HTMLElement>(".np-choose, .folderfield input, .folderfield button, .np-form .ipt")?.focus();
  }, [way]);

  function choose(path: string) {
    // The name follows the folder until the person types their own.
    if (!title.trim() || (folder && title === folderTitle(folder))) setTitle(folderTitle(path));
    setFolder(path);
    setError(undefined);
  }

  async function run(work: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      navigate(await work());
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (here) keepWay(way);
    if (way === "folder") {
      if (!folder) return;
      const path = folder;
      void run(async () => {
        const linked = projects.find((p) => p.folder && same(p.folder, path));
        if (linked) return `/projects/${linked.id}`;
        const project = await client.createProject({ title: title.trim() || folderTitle(path) });
        try {
          await client.linkFolder(project.id, path);
          // Not kept in sync: the files were read by that first look, and stay as sources once unlinked.
          if (!sync) await client.unlinkFolder(project.id);
        } catch (err) {
          // A folder that cannot be linked leaves no empty project behind.
          await client.deleteProject(project.id).catch(() => undefined);
          throw err;
        }
        return `/projects/${project.id}`;
      });
      return;
    }
    void run(async () => {
      const added = await queue.run();
      const { project, first } = await finishProject(client, title, added);
      return first ? `/projects/${project.id}?source=${first.source.id}` : `/projects/${project.id}`;
    });
  }

  const waiting = queue.entries.length;

  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div
        ref={dialogRef}
        className={`np-dialog${narrow ? " np-sheet" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => e.preventDefault()}
      >
        {narrow && <span className="np-grab" aria-hidden="true" />}
        <div className="np-dh">
          <h2 id={titleId}>New project</h2>
          <button type="button" className="ib" aria-label="Close" disabled={busy} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <form className="np-form" onSubmit={submit}>
          {here && (
            <div className="np-ways">
              <Segmented options={WAYS} value={way} onChange={(next) => (pickWay(next), setError(undefined))} label="How to start" />
            </div>
          )}
          {way === "folder" ? (
            <>
              <div className="field">
                <span>Folder</span>
                {folder ? (
                  <div className="np-folder">
                    <span className="np-folder-ico" aria-hidden="true">
                      <Icon name="folder" />
                    </span>
                    <span className="np-folder-txt">
                      <b>{folderTitle(folder)}</b>
                      <code title={folder}>{folder}</code>
                    </span>
                    <OutlineButton className="np-cancel" disabled={busy} onClick={() => setFolder(undefined)}>
                      Change
                    </OutlineButton>
                  </div>
                ) : folderDialog() ? (
                  <button type="button" className="np-choose" disabled={busy} onClick={() => void folderDialog()?.().then((path) => path && choose(path))}>
                    <Icon name="folder" />
                    <span>
                      <b>Choose a folder…</b>
                      <small>Its files become your sources and stay where they are</small>
                    </span>
                  </button>
                ) : (
                  <FolderField label="Folder to open" action="Use" busy={busy} onPick={choose} />
                )}
              </div>
              <label className="field">
                <span>Name</span>
                <input
                  ref={nameRef}
                  className="ipt"
                  placeholder="Taken from the folder"
                  maxLength={200}
                  value={title}
                  disabled={busy}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <div className={`np-sync${sync ? " on" : ""}`}>
                <span className="np-sync-txt">
                  <b>Keep in sync</b>
                  <span>
                    {sync
                      ? "New and changed files show up within a few seconds while Open Sourcebook is open. Nothing is copied."
                      : "The files are read once now. Later changes in the folder are not picked up."}
                  </span>
                </span>
                <Switch checked={sync} onChange={setSync} label="Keep in sync" disabled={busy} />
              </div>
            </>
          ) : (
            <>
              <label className="field">
                <span>Name</span>
                <input
                  ref={nameRef}
                  className="ipt"
                  placeholder={narrow ? "Leave blank to name it from a source" : "Leave blank to name it from your first source"}
                  maxLength={200}
                  value={title}
                  disabled={busy}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <SourceAdder onEntries={queue.add} disabled={busy} noFolder={here} />
              <AddingList entries={queue.entries} onRemove={busy ? undefined : queue.remove} />
              {here && (
                <p className="np-hint">
                  <Icon name="folder" />
                  <span>
                    A whole folder you keep adding to?{" "}
                    <button type="button" className="link" onClick={() => pickWay("folder")}>
                      Open it as a folder
                    </button>{" "}
                    so the project stays in step.
                  </span>
                </p>
              )}
            </>
          )}
          <ErrorNotice error={error} />
          <div className="np-foot">
            <span className="np-later">{way === "folder" ? "You can unlink it later in the project." : "You can add sources later too."}</span>
            {!narrow && (
              <OutlineButton className="np-cancel" disabled={busy} onClick={onClose}>
                Cancel
              </OutlineButton>
            )}
            {way === "folder" ? (
              <PrimaryButton type="submit" wide={narrow} disabled={busy || !folder}>
                {busy ? "Opening…" : "Open folder"}
              </PrimaryButton>
            ) : (
              <PrimaryButton type="submit" wide={narrow} disabled={busy}>
                {busy ? (waiting > 0 ? "Reading and creating…" : "Creating…") : "Create"}
              </PrimaryButton>
            )}
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
