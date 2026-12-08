import { useEffect, useRef, useState } from "react";
import type { JsonObject, Output, PlanView, Provider } from "../api/types";
import { errorText, isApiError } from "../api/errors";
import { useApi, useProviders } from "../app/context";
import { OutlineButton, PrimaryButton } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { MakerPicker, type MakerPick } from "../make/MakerPicker";
import { t } from "../strings";
import "./review-after.css";

/** How often a review under way is read. */
const POLL_MS = 2000;
const LIVE: ReadonlySet<string> = new Set(["queued", "running", "waiting"]);
/** A review the person stopped: not a failure, and it does not count, so the button comes back. */
const STOPPED = "cancelled";

/**
 * Over a finished thing being watched (engine/docs/api.md, "Reviewing a finished video"): "Review this video" when it
 * was never reviewed, a small sheet to say what to fix (for its maker only) and who reviews, the review going on with
 * Stop, and once it is done the one before and the one after, each saying which it is, with a way to watch the other
 * and to keep this one. Drawn only for a thing that says it can (`reviewsAfter`) or is one of a reviewed pair.
 * Nothing here names a format.
 */
export function ReviewAfter({ output, onPlay, onPlanChange }: { output: Output; onPlay: (outputId: string, itemId: string) => void; onPlanChange?: ((view: PlanView) => void) | undefined }) {
  const client = useApi();
  const [o, setO] = useState(output);
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  // The review the person stopped, so it reads as stopped even while the engine is still ending it.
  const [stopped, setStopped] = useState<string>();
  const reviewing = o.reviewing && o.reviewing.id !== stopped && o.reviewing.status !== STOPPED ? o.reviewing : undefined;
  const canReview = !!o.reviewsAfter || (!!o.reviewing && !reviewing);
  const live = !!reviewing && LIVE.has(reviewing.status);

  // A review under way is read again and again until it is done, failed or stopped; then the plan is read once.
  const plan = useRef(onPlanChange);
  useEffect(() => {
    plan.current = onPlanChange;
  });
  useEffect(() => {
    if (!live) return;
    let gone = false;
    const timer = window.setInterval(() => {
      void client.getOutput(o.id).then(
        (fresh) => {
          if (gone) return;
          setO(fresh);
          if (!(fresh.reviewing && LIVE.has(fresh.reviewing.status)) && o.planId) void client.getPlan(o.planId).then((v) => !gone && plan.current?.(v), () => undefined);
        },
        () => undefined,
      );
    }, POLL_MS);
    return () => {
      gone = true;
      window.clearInterval(timer);
    };
  }, [client, live, o.id, o.planId]);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  const reread = async () => setO(await client.getOutput(o.id));
  const itemId = o.itemId;
  const pair = o.reviewPair;

  if (pair && itemId && !kept) {
    const before = pair.before === o.id;
    const other = before ? pair.after : pair.before;
    return (
      <div className="rvafter rvblock rvpair" role="group" aria-label={before ? t("reviewAfter.before") : t("reviewAfter.after")}>
        <b className="rvline">
          <span className={`rvdot${before ? "" : " done"}`} aria-hidden="true" />
          {before ? t("reviewAfter.before") : t("reviewAfter.after")}
        </b>
        <span className="rvacts">
          <OutlineButton icon="play" onClick={() => onPlay(other, itemId)}>
            {before ? t("reviewAfter.watchAfter") : t("reviewAfter.watchBefore")}
          </OutlineButton>
          <PrimaryButton
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await client.keepReviewed(o.id);
                setKept(true);
                if (o.planId) onPlanChange?.(await client.getPlan(o.planId));
              })
            }
          >
            {t("reviewAfter.keep")}
          </PrimaryButton>
        </span>
        {error !== undefined && <small className="rverr">{errorText(error)}</small>}
      </div>
    );
  }
  if (kept) {
    return (
      <div className="rvafter rvkept" role="status">
        <Icon name="check" />
        <span>{t("reviewAfter.kept")}</span>
      </div>
    );
  }
  if (reviewing) {
    const job = reviewing;
    const failed = !live;
    const stop = async () => {
      await client.cancelJob(job.id);
      setStopped(job.id);
      await reread();
    };
    return (
      <div className="rvafter rvblock" role="status">
        <span className="rvline">
          {!failed && <span className="rvdot live" aria-hidden="true" />}
          <span>{failed ? (job.errorMessage ? t("reviewAfter.failedWith", { message: job.errorMessage }) : t("reviewAfter.failed")) : job.step ? t("reviewAfter.reviewingStep", { step: job.step }) : t("reviewAfter.reviewing")}</span>
        </span>
        <OutlineButton icon={failed ? undefined : "stop"} disabled={busy} onClick={() => void act(async () => (failed ? (await client.retryJob(job.id), await reread()) : await stop()))}>
          {failed ? t("reviewAfter.tryAgain") : t("reviewAfter.stop")}
        </OutlineButton>
        {error !== undefined && <small className="rverr">{errorText(error)}</small>}
      </div>
    );
  }
  if (!canReview) return null;
  return (
    <>
      {!asking && (
        <div className="rvafter rvsolo">
          <OutlineButton icon="eye" onClick={() => (setError(undefined), setAsking(true))}>
            {t("reviewAfter.button")}
          </OutlineButton>
        </div>
      )}
      {asking && (
        <ReviewSheet
          output={o}
          busy={busy}
          error={error}
          onCancel={() => setAsking(false)}
          onReview={(note, pick) =>
            void act(async () => {
              const r = await client.reviewOutput(o.id, { ...(note ? { note } : {}), ...(pick ?? {}) });
              setStopped(undefined);
              setO({ ...o, reviewsAfter: false, reviewing: { ...r.job, attempt: 1 } });
              setAsking(false);
            })
          }
        />
      )}
    </>
  );
}

/** The small sheet: what to fix, for the maker only and optional; who reviews; and Review. */
function ReviewSheet({ output, busy, error, onCancel, onReview }: { output: Output; busy: boolean; error: unknown; onCancel: () => void; onReview: (note: string | undefined, pick: MakerPick | undefined) => void }) {
  const [note, setNote] = useState("");
  const [pick, setPick] = useState<MakerPick>();
  const [choosing, setChoosing] = useState(false);
  const { providers } = useProviders();
  const made = madeWith(output.payload);
  const who = pick ? pickWords(pick, providers?.providers.find((p) => p.id === pick.agent)) : made ? `${t("reviewAfter.same")} · ${made}` : t("reviewAfter.same");
  // Opening the sheet moves the focus into it, to the note.
  const first = useRef<HTMLTextAreaElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <form
      className="rvsheet"
      role="dialog"
      aria-label={t("reviewAfter.title")}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onReview(note.trim() || undefined, pick);
      }}
      onKeyDown={(e) => {
        // Escape in the reviewer picker (drawn inside this form) closes only the picker, by its own key handling.
        if (e.key === "Escape" && !(e.target instanceof Element && e.target.closest(".picker-layer"))) {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <b className="rvtitle">{t("reviewAfter.title")}</b>
      <p className="rvabout">{t("reviewAfter.about")}</p>
      <label>
        <span>{t("reviewAfter.comment")}</span>
        <textarea ref={first} rows={2} value={note} maxLength={2000} aria-label={t("reviewAfter.comment")} placeholder={t("reviewAfter.placeholder")} onChange={(e) => setNote(e.target.value)} />
        <small>{t("reviewAfter.commentHint")}</small>
      </label>
      <div className="rvwho">
        <span className="rvwho-tx">
          <span>{t("reviewAfter.who")}</span>
          <b>{who}</b>
        </span>
        <OutlineButton onClick={() => setChoosing(true)}>{t("reviewAfter.change")}</OutlineButton>
      </div>
      {error !== undefined && <small className="rverr">{reviewError(error)}</small>}
      <div className="rvrow">
        <OutlineButton onClick={onCancel}>{t("reviewAfter.cancel")}</OutlineButton>
        <PrimaryButton type="submit" disabled={busy}>
          {t("reviewAfter.review")}
        </PrimaryButton>
      </div>
      {choosing && (
        <MakerPicker
          scope={output.type}
          role="reviewer"
          value={pick ?? null}
          note={t("reviewAfter.pickerNote")}
          // Off is not offered here (a review needs a reviewer); no pick leaves the one there.
          onChange={(p) => (p && setPick(p), setChoosing(false))}
          onClose={() => setChoosing(false)}
        />
      )}
    </form>
  );
}

/** Who made it, in a few words, from its payload (`render.maker.agent` on a video): its label or id, model and effort. */
function madeWith(payload: JsonObject | undefined): string | undefined {
  const render = payload?.render;
  const maker = render && typeof render === "object" && !Array.isArray(render) ? render.maker : undefined;
  const agent = maker && typeof maker === "object" && !Array.isArray(maker) ? maker.agent : undefined;
  if (!agent || typeof agent !== "object" || Array.isArray(agent)) return undefined;
  const name = typeof agent.label === "string" ? agent.label : typeof agent.id === "string" ? agent.id : undefined;
  return name ? [name, agent.model, agent.effort].filter((part): part is string => typeof part === "string" && !!part).join(" · ") : undefined;
}

/** A picked reviewer in words: the agent's name, its model's and its effort's, by their ids only when not listed. */
function pickWords(pick: MakerPick, provider: Provider | undefined): string {
  const model = pick.model ? (provider?.models.find((m) => m.id === pick.model)?.label ?? pick.model) : undefined;
  const effort = pick.effort ? (provider?.efforts.find((e) => e.id === pick.effort)?.label ?? pick.effort) : undefined;
  return [provider?.label ?? pick.agent, model, effort].filter(Boolean).join(" · ");
}

/** What a refused review says: plain words for the two the person can meet, else the engine's own. */
function reviewError(e: unknown): string {
  if (isApiError(e, "already_reviewed")) return t("reviewAfter.alreadyReviewed");
  if (isApiError(e, "being_made")) return t("reviewAfter.beingMade");
  return errorText(e);
}
