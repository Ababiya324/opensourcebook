import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Project, ProjectDuplicated } from "../api/types";
import { useApi } from "../app/context";
import { ErrorNotice } from "../app/Status";
import { Icon } from "../design/Icon";
import { t } from "../strings";
import "./duplicateProject.css";

/**
 * Asks before a project is duplicated: the copy is named "<title> (copy)" and gets its own copy of every source.
 * "Also copy the chats" is off unless the person ticks it. Nothing is changed in the original.
 */
export function DuplicateProject({ project, onCancel, onDone }: { project: Project; onCancel: () => void; onDone: (made: ProjectDuplicated) => void }) {
  const client = useApi();
  const titleId = useId();
  const [chats, setChats] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);
  const latest = useRef({ busy, onCancel });
  useEffect(() => {
    latest.current = { busy, onCancel };
  });
  useEffect(() => {
    const escape = (e: KeyboardEvent) => e.key === "Escape" && !latest.current.busy && latest.current.onCancel();
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, []);
  async function duplicate() {
    setBusy(true);
    setError(undefined);
    try {
      onDone(await client.duplicateProject(project.id, chats));
    } catch (e) {
      setBusy(false);
      setError(e);
    }
  }
  return createPortal(
    <div className="scrim dup-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className="confirm dup" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{t("duplicateProject.title", { title: project.title })}</h2>
        <p>{t("duplicateProject.body", { copy: t("duplicateProject.copyName", { title: project.title }) })}</p>
        <label className="dup-chats">
          <span className="dup-box">
            <input type="checkbox" checked={chats} disabled={busy} onChange={(e) => setChats(e.target.checked)} />
            <Icon name="check" />
          </span>
          {t("duplicateProject.alsoChats")}
        </label>
        <ErrorNotice error={error} />
        <div className="acts">
          <button ref={cancel} className="btn ghost" type="button" disabled={busy} onClick={onCancel}>
            {t("duplicateProject.cancel")}
          </button>
          <button className="btn" type="button" disabled={busy} onClick={() => void duplicate()}>
            {busy ? t("duplicateProject.duplicating") : t("duplicateProject.duplicate")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
