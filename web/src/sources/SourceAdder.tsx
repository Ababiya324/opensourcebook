import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Icon } from "../design/Icon";
import { useApi } from "../app/context";
import { errorText } from "../api/errors";
import { countFiles, readableFiles } from "./fileTypes";
import { fromDataTransfer, fromFolderPick } from "./dropped";
import { linkKind } from "./linkKind";
import { paperName } from "./paperName";
import { canAddLine } from "./canAdd";
import { WhatCanIAdd } from "./WhatCanIAdd";
import { fileEntry, linkEntry, textEntry, type NewEntry } from "./useAddQueue";
import { useNarrow } from "./useNarrow";
import type { QueueEntry } from "./addFiles";
import "./sourceAdder.css";
import { t } from "../strings";

/** The ways to add something other than a file from this computer. */
export type Tile = "youtube" | "drive" | "github" | "paper" | "link" | "text";

const tiles = (): ReadonlyArray<{ id: Tile; label: string; short: string; icon: ReactNode }> => [
  {
    id: "youtube",
    label: t("sourceAdder.youtube"),
    short: t("sourceAdder.youtube"),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="5" width="20" height="14" rx="4" fill="#FF0033" />
        <path d="M10 9l5 3-5 3z" fill="#FFFFFF" />
      </svg>
    ),
  },
  {
    id: "drive",
    label: t("sourceAdder.googleDrive"),
    short: t("sourceAdder.drive"),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8.2 3h7.6l6.2 10.6h-7.6z" fill="#FFC107" />
        <path d="M8.2 3L2 13.6l3.8 6.6 6.2-10.6z" fill="#1FA463" />
        <path d="M5.8 20.2h12.4l3.8-6.6H9.6z" fill="#4285F4" />
      </svg>
    ),
  },
  {
    id: "github",
    label: t("sourceAdder.github"),
    short: t("sourceAdder.github"),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="currentColor"
          d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.4-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.3 4.7-4.6 5 .4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5A10 10 0 0 0 12 2z"
        />
      </svg>
    ),
  },
  { id: "paper", label: t("sourceAdder.paper"), short: t("sourceAdder.paper"), icon: <Icon name="doc" /> },
  { id: "link", label: t("sourceAdder.link"), short: t("sourceAdder.link"), icon: <Icon name="link" /> },
  { id: "text", label: t("sourceAdder.pasteText"), short: t("sourceAdder.paste"), icon: <Icon name="context" /> },
];

interface Field {
  label: string;
  placeholder: string;
  /** A shorter placeholder for a phone. */
  short?: string;
  help?: string;
  /** The hosts its addresses must be on. */
  hosts?: RegExp;
  /** Takes a paper's DOI, arXiv id or Zotero link as typed, too. */
  names?: boolean;
  bad: string;
}

const field = (): Record<Exclude<Tile, "text">, Field> => ({
  youtube: { label: t("sourceAdder.youtubeLabel"), placeholder: "https://www.youtube.com/watch?v=…", hosts: /(^|\.)(youtube\.com|youtu\.be)$/i, bad: t("sourceAdder.youtubeBad") },
  drive: { label: t("sourceAdder.driveLabel"), placeholder: "https://drive.google.com/…", help: t("sourceAdder.driveHelp"), hosts: /(^|\.)(drive|docs)\.google\.com$/i, bad: t("sourceAdder.driveBad") },
  github: { label: t("sourceAdder.githubLabel"), placeholder: "https://github.com/owner/repo", help: t("sourceAdder.githubHelp"), hosts: /(^|\.)github\.com$/i, bad: t("sourceAdder.githubBad") },
  paper: {
    label: t("sourceAdder.paper"),
    placeholder: t("sourceAdder.paperPlaceholder"),
    help: t("sourceAdder.paperHelp"),
    hosts: /(^|\.)(arxiv\.org|doi\.org)$/i,
    names: true,
    bad: t("sourceAdder.paperBad"),
  },
  link: {
    label: t("sourceAdder.link"),
    placeholder: t("sourceAdder.linkPlaceholder"),
    short: t("sourceAdder.linkShort"),
    names: true,
    bad: t("sourceAdder.linkBad"),
  },
});

/** What the tiles with their own field read as, so a pill there says what was recognized. */
const PILL_FIELDS: ReadonlySet<Tile> = new Set(["github", "paper", "link"]);

/** A web address as typed, or nothing when it is not one (or not on the given host). */
function readAddress(value: string, hosts?: RegExp): string | undefined {
  const raw = value.trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    if (!url.hostname.includes(".")) return undefined;
    if (hosts && !hosts.test(url.hostname)) return undefined;
    return url.href === raw || `${url.origin}/` === url.href ? raw.replace(/^(?!https?:)/i, "https://") : url.href;
  } catch {
    return undefined;
  }
}

export interface SourceAdderProps {
  /** Called with what was picked, dropped, typed or pasted. */
  onEntries: (entries: NewEntry[]) => void;
  disabled?: boolean;
  /** Opens one of the fields from the start. */
  initial?: Tile;
  /** Leaves out Choose a folder, where the caller offers a folder another way (New project's Open a folder). */
  noFolder?: boolean;
}

/**
 * The one way to add sources, in a new project and inside one: a big drop
 * area (Choose files, Choose a folder, drop files or folders), then YouTube,
 * Google Drive, GitHub, a paper, a link, or pasted text, and last a closed
 * "What can I add?" list. A link typed into GitHub, Paper or Link gets a pill
 * saying what it was taken for. It hands back what the person gave; what to
 * do with it (hold it until Create, or add it now) is the caller's.
 */
export function SourceAdder({ onEntries, disabled = false, initial, noFolder = false }: SourceAdderProps) {
  const narrow = useNarrow();
  const client = useApi();
  const ids = useId();
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<Tile | undefined>(initial);
  const [value, setValue] = useState("");
  const [title, setTitle] = useState("");
  const [bad, setBad] = useState<string>();
  const [over, setOver] = useState(false);
  const [note, setNote] = useState<string>();

  function took(found: { files: File[]; skipped: number }) {
    if (found.files.length > 0) onEntries(found.files.map(fileEntry));
    setNote(found.skipped > 0 ? t("sourceAdder.skipped", { files: countFiles(found.skipped) }) : found.files.length === 0 ? t("sourceAdder.nothingReadable") : undefined);
  }

  function pick(tile: Tile) {
    setOpen(open === tile ? undefined : tile);
    setValue("");
    setTitle("");
    setBad(undefined);
  }

  function submitField() {
    if (!open) return;
    if (open === "text") {
      if (!value.trim()) return;
      onEntries([textEntry(value, title)]);
    } else {
      const spec = field()[open];
      // A bare DOI reads as an address too (10.1038 is a host), so a paper's name is asked about first.
      const address = (spec.names ? paperName(value) : undefined) ?? readAddress(value, spec.hosts);
      if (!address) {
        setBad(spec.bad);
        return;
      }
      const kind = PILL_FIELDS.has(open) ? linkKind(value) : undefined;
      // A YouTube or Google Drive address in the Link field goes the same way as from its own tile.
      const via = kind === "YouTube" ? "youtube" : kind === "Google Drive" ? "drive" : open === "youtube" || open === "drive" ? open : "link";
      onEntries([linkEntry(address, via, kind && kind !== "YouTube" && kind !== "Google Drive" && kind !== "Web page" ? kind : undefined)]);
    }
    setOpen(undefined);
    setValue("");
    setTitle("");
    setBad(undefined);
  }

  function onDragOver(e: DragEvent) {
    e.preventDefault();
    if (!disabled) setOver(true);
  }
  function onDragLeave(e: DragEvent) {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
  }
  async function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    if (disabled) return;
    let dropped;
    try {
      dropped = await fromDataTransfer(e.dataTransfer, () => readableFiles(client));
    } catch (err) {
      setNote(errorText(err));
      return;
    }
    if (dropped.text !== undefined) {
      const address = readAddress(dropped.text);
      if (address && !/\s/.test(dropped.text.trim())) onEntries([linkEntry(address, /youtu(\.be|be\.com)/i.test(address) ? "youtube" : "link")]);
      else onEntries([textEntry(dropped.text, "")]);
      setNote(undefined);
      return;
    }
    took(dropped);
  }

  const fieldId = `${ids}-field`;
  const spec = open && open !== "text" ? field()[open] : undefined;
  const recognized = open && PILL_FIELDS.has(open) ? linkKind(value) : undefined;

  return (
    <div className={`sadder${narrow ? " compact" : ""}`} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={(e) => void onDrop(e)}>
      <div className="sadder-sec">
        <span className="sadder-lbl">{narrow ? t("sourceAdder.fromPhone") : t("sourceAdder.fromComputer")}</span>
        <div className={`sadder-drop${over ? " over" : ""}`}>
          {!narrow && (
            <>
              <span className="sadder-up" aria-hidden="true">
                <Icon name="upload" />
              </span>
              <div className="sadder-txt">
                <b>{t("sourceAdder.dropHere")}</b>
                <span>{canAddLine()}</span>
              </div>
            </>
          )}
          {narrow && <span className="sadder-hint">{canAddLine()}</span>}
          <div className="sadder-btns">
            <button type="button" className="btn soft" disabled={disabled} onClick={() => files.current?.click()}>
              <Icon name="doc" />
              {t("sourceAdder.chooseFiles")}
            </button>
            {!noFolder && (
              <button type="button" className="btn ghost" disabled={disabled} onClick={() => folder.current?.click()}>
                <Icon name="folder" />
                {t("sourceAdder.chooseFolder")}
              </button>
            )}
          </div>
          <input
            ref={files}
            type="file"
            multiple
            hidden
            aria-label={t("sourceAdder.filesLabel")}
            disabled={disabled}
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (picked.length) took({ files: picked, skipped: 0 });
            }}
          />
          <input
            ref={(el) => {
              folder.current = el;
              el?.setAttribute("webkitdirectory", "");
            }}
            type="file"
            multiple
            hidden
            aria-label={t("sourceAdder.folderLabel")}
            disabled={disabled}
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []);
              e.target.value = "";
              // Kept by the engine's own list of the types it takes.
              readableFiles(client).then(
                (isReadable) => took(fromFolderPick(list, isReadable)),
                (err: unknown) => setNote(errorText(err)),
              );
            }}
          />
        </div>
        {note && (
          <p className="sadder-note" role="status">
            {note}
          </p>
        )}
      </div>

      <div className="sadder-sec">
        <span className="sadder-lbl">{t("sourceAdder.fromElsewhere")}</span>
        <div className="sadder-tiles">
          {tiles().map((tile) => (
            <button
              key={tile.id}
              type="button"
              className={`sadder-tile${open === tile.id ? " on" : ""}`}
              aria-expanded={open === tile.id}
              aria-controls={open === tile.id ? fieldId : undefined}
              disabled={disabled}
              onClick={() => pick(tile.id)}
            >
              <span className={`sadder-ic ${tile.id}`}>{tile.icon}</span>
              <b>{narrow ? tile.short : tile.label}</b>
            </button>
          ))}
        </div>
        {open && (
          <div
            className="sadder-field"
            id={fieldId}
            onKeyDown={(e) => {
              // Enter in a one-line field adds it, without sending the form this sits in.
              if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
                e.preventDefault();
                submitField();
              }
            }}
          >
            {spec ? (
              <>
                <div className={`sadder-ipt${recognized ? " known" : ""}`}>
                  <input
                    className="ipt"
                    autoFocus
                    inputMode="url"
                    aria-label={spec.label}
                    aria-invalid={bad ? true : undefined}
                    placeholder={narrow && spec.short ? spec.short : spec.placeholder}
                    value={value}
                    disabled={disabled}
                    onChange={(e) => {
                      setValue(e.target.value);
                      setBad(undefined);
                    }}
                  />
                  {open && PILL_FIELDS.has(open) && (
                    <span className="sadder-kindat" aria-live="polite">
                      {recognized && (
                        <span className="sadder-kind">
                          <span className="sr-only">{t("sourceAdder.readsAs")}</span>
                          {recognized}
                        </span>
                      )}
                    </span>
                  )}
                </div>
                {spec.help && <small className="sadder-help">{spec.help}</small>}
              </>
            ) : (
              <>
                <input className="ipt" aria-label={t("sourceAdder.titleLabel")} placeholder={t("sourceAdder.titlePlaceholder")} value={title} disabled={disabled} onChange={(e) => setTitle(e.target.value)} />
                <textarea className="ipt" autoFocus aria-label={t("sourceAdder.textLabel")} rows={4} placeholder={t("sourceAdder.textPlaceholder")} value={value} disabled={disabled} onChange={(e) => setValue(e.target.value)} />
              </>
            )}
            {bad && (
              <small className="sadder-bad" role="alert">
                {bad}
              </small>
            )}
            <div className="sadder-add">
              <button type="button" className="btn soft" disabled={disabled || !value.trim()} onClick={submitField}>
                {t("sourceAdder.add")}
              </button>
            </div>
          </div>
        )}
      </div>

      <WhatCanIAdd />
    </div>
  );
}

/** The things being added, one row each: its name, what it is, where it stands; a waiting one can be taken out. */
/** The two answers to a row's question; the first takes the focus as the question appears. */
function AskButtons({ answer }: { answer: (use: boolean) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="srow-ask">
      <button ref={first} type="button" className="btn ghost small" onClick={() => answer(false)}>
        {t("addQueue.skip")}
      </button>
      <button type="button" className="btn small" onClick={() => answer(true)}>
        {t("addQueue.useAnyway")}
      </button>
    </div>
  );
}

/** A small "i" in a ring, for a line that tells and asks nothing. */
function InfoMark() {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}

export function AddingList({ entries, onRemove, label = t("sourceAdder.adding") }: { entries: readonly QueueEntry[]; onRemove?: (id: string) => void; label?: string }) {
  if (entries.length === 0) return null;
  return (
    <div className="sadder-sec">
      <span className="sadder-lbl">{label}</span>
      <ul className="srows" aria-label={label}>
        {entries.map((e) => {
          const { state, text, note, answer } = e.status;
          return (
            <li key={e.id} className={`srow ${state}`}>
              {state === "asking" ? (
                <span className="srow-warn" aria-hidden="true">
                  <Icon name="alert" />
                </span>
              ) : (
                <span className="dot" aria-hidden="true" />
              )}
              <div className="nm">
                <b>{e.label}</b>
                {state === "asking" ? <span className="ask" role="status">{text}</span> : <span>{state === "waiting" || !text ? e.kind : `${e.kind} · ${text}`}</span>}
                {note && (
                  <span className="note">
                    <InfoMark />
                    <span>{note}</span>
                  </span>
                )}
              </div>
              {answer && <AskButtons answer={answer} />}
              {onRemove && state === "waiting" && (
                <button type="button" className="ib" aria-label={t("sourceAdder.removeEntry", { name: e.label })} onClick={() => onRemove(e.id)}>
                  <Icon name="x" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
