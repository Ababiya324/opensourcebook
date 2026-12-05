import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { FormatDescriptor, Item, Json, SettingField } from "../api/types";
import { useApi } from "../app/context";
import { ErrorNotice } from "../app/Status";
import { AutoCustom } from "../design/AutoCustom";
import { OutlineButton, PrimaryButton } from "../design/Buttons";
import { FormatTile } from "../design/FormatTile";
import { findFormat } from "../design/formatLook";
import { Icon } from "../design/Icon";
import { Switch } from "../design/ui";
import { MadeByBox } from "../make/MadeByBox";
import { ShapeField } from "../make/ShapeSettings";
import { StyleStrip } from "../make/StyleStrip";
import { draftOf, toPatch, type Draft } from "./itemDraft";
import { usePlan } from "./PlanContext";
import { fieldValue, setField, visibleFields } from "./planModel";
import { SceneList } from "./SceneList";
import { t } from "../strings";

/**
 * The scene planning settings a maker with scene planning offers
 * (engine/docs/api.md, "A plan's video style and changing a stopped video"):
 * the notes change a scene list already planned, so they show only once the
 * item has one, or will wait for one to be approved.
 */
const APPROVE_KEY = "approveScenes";
const NOTES_KEY = "scenePlan";

/**
 * Videos are drawn in portrait only for now; the other shapes the engine
 * lists show as coming, with where to help (docs/ROADMAP.md, landscape videos).
 */
const SHAPE_KEY = "aspect";
const SHAPES_READY: ReadonlySet<string> = new Set(["portrait"]);
const SHAPES_SOON_LINK = "https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/47";

/** Plans whose stopped item can be made again at once (`POST .../retry`). */
const GOES_ON = new Set(["running", "failed", "cancelled"]);

/**
 * A stopped item of a started plan, opened in place to change what it asks
 * for: its title, what it covers and its settings, the only parts the engine
 * takes once a plan has started. Saving makes it again where the plan allows.
 */
export function StoppedRequest({ item, onClose }: { item: Item; onClose: () => void }) {
  const { view, formats, edit, busy, error } = usePlan();
  const client = useApi();
  const ids = useId();
  const before = draftOf(item);
  const [draft, setDraft] = useState<Draft>(before);
  const [problem, setProblem] = useState<string>();
  const format = findFormat(formats, item.type);
  const settings = draft.settings;
  const setSetting = (key: string, value: Json | undefined) => setDraft((d) => ({ ...d, settings: setField(format, d.settings, key, value) }));

  const fields = visibleFields(format, settings).filter((f) => f.kind !== "agent");
  const notesShown = Boolean(item.job?.sceneList) || fieldValue(format, settings, APPROVE_KEY) === true;
  const main = fields.filter((f) => f.kind !== "toggle" && f.kind !== "text");
  const asks = fields.filter((f) => (f.kind === "toggle" || f.kind === "text") && (f.key !== NOTES_KEY || notesShown));
  const goesOn = GOES_ON.has(view.plan.status);

  async function save(e: FormEvent) {
    e.preventDefault();
    const patch = toPatch(before, draft);
    if ("error" in patch) return setProblem(patch.error);
    setProblem(undefined);
    if (Object.keys(patch.value).length > 0 && !(await edit(() => client.updateItem(view.plan.id, item.id, patch.value)))) return;
    if (goesOn && !(await edit(() => client.retryItem(view.plan.id, item.id)))) return;
    onClose();
  }

  return (
    <form className="plp-req" onSubmit={save} aria-label={t("planStoppedRequest.change", { title: item.title })}>
      <div className="plp-req-head">
        <FormatTile id={item.type} formats={formats} size="sm" />
        <b>{t("planStoppedRequest.heading")}</b>
        <span className="plp-pill stopped">
          <span className="dot" aria-hidden="true" />
          {t("planStoppedRequest.stopped")}
        </span>
      </div>
      <label className="plp-f">
        <span>{t("planStoppedRequest.title")}</span>
        <input className="ipt" required maxLength={200} value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
      </label>
      <label className="plp-f">
        <span>{t("planStoppedRequest.covers")}</span>
        <textarea className="ipt" rows={3} maxLength={20000} value={draft.prompt} onChange={(e) => setDraft((d) => ({ ...d, prompt: e.target.value }))} />
      </label>
      {format &&
        main.map((field) => <RequestField key={field.key} format={format} field={field} value={fieldValue(format, settings, field.key)} onChange={(v) => setSetting(field.key, v)} />)}
      {format && <MadeByBox format={format} settings={settings} onChange={(next) => setDraft((d) => ({ ...d, settings: next }))} />}
      {format && asks.length > 0 && (
        <>
          <hr className="plp-req-rule" />
          {asks.map((field) =>
            field.kind === "toggle" ? (
              <div key={field.key} className="plp-sw">
                <div>
                  <b id={`${ids}-${field.key}`}>{field.label}</b>
                  {field.help && <span>{field.help}</span>}
                </div>
                <Switch label={field.label} checked={fieldValue(format, settings, field.key) === true} onChange={(on) => setSetting(field.key, on)} />
              </div>
            ) : (
              <div key={field.key} className="plp-f">
                {field.key === NOTES_KEY && item.job?.sceneList && (
                  <details className="plp-scenes-so-far">
                    <summary>{t("planStoppedRequest.sceneListSoFar")}</summary>
                    <SceneList text={item.job.sceneList} />
                  </details>
                )}
                <label htmlFor={`${ids}-${field.key}`}>{field.label}</label>
                <textarea
                  id={`${ids}-${field.key}`}
                  className="ipt"
                  rows={3}
                  maxLength={field.kind === "text" ? field.maxLength : undefined}
                  value={String(fieldValue(format, settings, field.key) ?? "")}
                  onChange={(e) => setSetting(field.key, e.target.value || undefined)}
                />
              </div>
            ),
          )}
        </>
      )}
      <p className="plp-lock">
        <Icon name="lock" />
        {t("planStoppedRequest.lock")}
      </p>
      {problem && <div className="notice error">{problem}</div>}
      <ErrorNotice error={error} />
      <div className="plp-edf">
        <span className="sp" />
        <OutlineButton onClick={onClose}>{t("planStoppedRequest.cancel")}</OutlineButton>
        <PrimaryButton type="submit" disabled={busy || !draft.title.trim()}>
          {goesOn ? t("planStoppedRequest.saveAgain") : t("planStoppedRequest.save")}
        </PrimaryButton>
      </div>
    </form>
  );
}

/**
 * One setting of the request: a length that can fit the brief as a switch
 * between that and a number, styles as pictures, and the rest as the make
 * sheet draws them.
 */
function RequestField({ format, field, value, onChange }: { format: FormatDescriptor; field: SettingField; value: Json | undefined; onChange: (v: Json | undefined) => void }) {
  const labelId = useId();
  if (field.kind === "number") {
    const zero = field.specialValues?.find((v) => v.value === (field.min ?? 0) && v.means === "auto");
    if (zero) {
      const step = field.step ?? 1;
      const n = typeof value === "number" && value !== zero.value ? value : null;
      return (
        <div className="ss-field plp-req-len">
          <span className="ss-lbl">{field.label}</span>
          <AutoCustom
            label={field.label}
            value={n}
            onChange={(v) => onChange(v ?? zero.value)}
            min={Math.max(field.min ?? 0, zero.value + step)}
            max={field.max ?? Number.MAX_SAFE_INTEGER}
            step={step}
            unit={field.unit ?? field.label.toLowerCase()}
            autoLabel={zero.label}
            customLabel={field.unit === "min" ? t("planStoppedRequest.minutes") : t("planStoppedRequest.custom")}
          />
        </div>
      );
    }
  }
  if (field.kind === "choice" && field.key === SHAPE_KEY && field.options.some((o) => SHAPES_READY.has(o.value))) {
    return <ShapeRow field={field} value={typeof value === "string" ? value : undefined} onChange={onChange} />;
  }
  if (field.kind === "choice" && field.options.some((o) => o.preview)) {
    return (
      <div className="ss-field">
        <span className="ss-lbl" id={labelId}>
          {field.label}
        </span>
        <StyleStrip format={format.id} label={field.label} value={typeof value === "string" ? value : null} onChange={onChange} />
      </div>
    );
  }
  return <ShapeField format={format} field={field} value={value} onChange={onChange} />;
}

/** A short name for a switch part: the engine's words without the ratio in brackets ("Portrait"). */
const shortName = (label: string) => label.replace(/\s*\([^)]*\)\s*/g, " ").trim();

/**
 * The shape row: the ready shape picks as usual; a shape still to come stays
 * in view, muted with "Soon", and pointing at it, focusing it or tapping it
 * opens a small note above it with where to help. Picking it changes nothing.
 */
function ShapeRow({ field, value, onChange }: { field: SettingField & { kind: "choice" }; value: string | undefined; onChange: (v: Json | undefined) => void }) {
  const [soon, setSoon] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  const noteId = useId();
  useEffect(() => {
    if (!soon) return;
    const outside = (e: PointerEvent | MouseEvent) => !box.current?.contains(e.target as Node) && setSoon(undefined);
    const keys = (e: KeyboardEvent) => e.key === "Escape" && setSoon(undefined);
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", keys);
    };
  }, [soon]);
  return (
    <div className="ss-field">
      <span className="ss-lbl">{field.label}</span>
      <div className="seg plp-shape" role="group" aria-label={field.label} ref={box}>
        {field.options.map((o) => {
          const ready = SHAPES_READY.has(o.value);
          if (ready) {
            return (
              <button key={o.value} type="button" aria-pressed={o.value === value} title={o.description} onClick={() => onChange(o.value)}>
                {shortName(o.label)}
              </button>
            );
          }
          const open = soon === o.value;
          return (
            <span key={o.value} className="plp-soon-wrap" onMouseEnter={() => setSoon(o.value)} onMouseLeave={() => setSoon((s) => (s === o.value ? undefined : s))}
              onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setSoon((s) => (s === o.value ? undefined : s))}
            >
              <button
                type="button"
                className="plp-soon"
                aria-disabled="true"
                aria-pressed={o.value === value}
                aria-describedby={open ? noteId : undefined}
                onFocus={() => setSoon(o.value)}
                onClick={() => setSoon(o.value)}
              >
                {shortName(o.label)} <small>{t("planStoppedRequest.soon")}</small>
              </button>
              {open && (
                <span className="plp-soon-note" id={noteId} role="note">
                  {t("planStoppedRequest.shapesSoon")}{" "}
                  <a href={SHAPES_SOON_LINK} target="_blank" rel="noreferrer">
                    {t("planStoppedRequest.helpBuild")}
                  </a>
                </span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}
