import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { Activity as ActivityData, ActivityMaking, ActivityTotals, ActivityTurn } from "../api/types";
import { useApi, useFormats } from "../app/context";
import { LoadState } from "../app/Status";
import { useLoad } from "../app/useLoad";
import { useTitle } from "../app/useTitle";
import { OUTLINE_BUTTON, OutlineButton } from "../design/Buttons";
import { FormatTile } from "../design/FormatTile";
import { lookFor, type FormatLike } from "../design/formatLook";
import { Icon } from "../design/Icon";
import { Making } from "../design/Making";
import { Empty } from "../design/ui";
import { ACTIVITY_REFRESH_MS, duration, linkOf, tokens } from "./activityWords";
import { t } from "../strings";
import "./activity.css";

/**
 * Settings › Advanced › Activity: what the agents are doing and what each run took, on this computer. What is being
 * made now on top, then every finished agent turn, newest first. Time and tokens only: no screen shows money
 * (docs/DECISIONS.md #45).
 */
export function Activity() {
  useTitle(t("activity.title"));
  const client = useApi();
  const formats = useFormats();
  const [params, setParams] = useSearchParams();
  const shape = params.get("shape") ?? "";
  const project = params.get("project") ?? "";
  const filter = { ...(shape ? { shape } : {}), ...(project ? { project } : {}) };
  const key = `${shape}|${project}`;
  const first = useLoad(() => client.activity({ ...filter, dayStart: startOfToday() }), [client, key]);
  const [older, setOlder] = useState<{ key: string; turns: ActivityTurn[]; nextCursor?: string }>();
  const [olderError, setOlderError] = useState<unknown>();
  const data = first.data;
  const making = data?.making ?? [];
  const live = making.length > 0;

  // A quiet read again every few seconds while something is being made, only while the page is in view.
  const reload = first.reload;
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void reload();
    }, ACTIVITY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [live, reload]);

  const extra = older?.key === key ? older : undefined;
  const turns = merged(data?.turns ?? [], extra?.turns ?? []);
  const cursor = extra ? extra.nextCursor : data?.nextCursor;

  function setFilter(name: "shape" | "project", value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  }
  async function showOlder() {
    if (!cursor) return;
    setOlderError(undefined);
    try {
      const page = await client.activity({ ...filter, cursor, dayStart: startOfToday() });
      setOlder({ key, turns: [...(extra?.turns ?? []), ...page.turns], ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) });
    } catch (e) {
      setOlderError(e);
    }
  }

  return (
    <div className="act">
      <Link className="sx-back" to="/settings#advanced" aria-label={t("activity.backToSettings")}>
        <Icon name="chev-l" />
        {t("activity.settings")}
      </Link>
      <header className="act-head">
        <div>
          <h1>{t("activity.title")}</h1>
          <p>{t("activity.lead")}</p>
        </div>
        <OutlineButton icon="retry" disabled={first.loading} onClick={() => void first.reload()}>
          {first.loading && data ? t("activity.refreshing") : t("activity.refresh")}
        </OutlineButton>
      </header>

      {!data && <LoadState loading={first.loading} error={first.error} what={t("activity.what")} onRetry={() => void first.reload()} />}
      {data && (
        <>
          {data.totals && <Totals today={data.totals.today} week={data.totals.week} />}
          <Filters data={data} formats={formats} shape={shape} project={project} onChange={setFilter} />

          <section className="act-sec" aria-labelledby="act-making">
            <h2 id="act-making">{t("activity.beingMade")}</h2>
            {making.length === 0 ? (
              <p className="act-quiet">{t("activity.nothingMaking")}</p>
            ) : (
              <ul className="act-making">
                {making.map((thing) => (
                  <li key={thing.jobId}>
                    <MakingRow thing={thing} formats={formats} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="act-sec" aria-labelledby="act-turns">
            <h2 id="act-turns">{t("activity.agentTurns")}</h2>
            <ConnectorWords data={data} />
            {data.connector === "ready" && turns.length === 0 && (
              <Empty title={shape || project ? t("activity.noTurnsFilter") : t("activity.noTurnsYet")}>
                {shape || project ? t("activity.tryAll") : t("activity.noTurnsHint")}
              </Empty>
            )}
            {turns.length > 0 && <TurnTable turns={turns} formats={formats} />}
            {olderError !== undefined && (
              <p className="notice error" role="alert">
                {t("activity.olderFailed")}
              </p>
            )}
            {cursor && (
              <div className="act-more">
                <OutlineButton onClick={() => void showOlder()}>{t("activity.showOlder")}</OutlineButton>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** Today and the last 7 days, in three small numbers each. */
function Totals({ today, week }: { today: ActivityTotals; week: ActivityTotals }) {
  return (
    <section className="act-totals" aria-label={t("activity.totals")}>
      {[
        { label: t("activity.today"), totals: today },
        { label: t("activity.last7"), totals: week },
      ].map(({ label, totals }) => (
        <div key={label} className="act-total card">
          <span className="act-total-l">{label}</span>
          <dl>
            <div>
              <dt>{t("activity.turns")}</dt>
              <dd>{totals.turns}</dd>
            </div>
            <div>
              <dt>{t("activity.time")}</dt>
              <dd>{duration(totals.seconds)}</dd>
            </div>
            <div>
              <dt>{t("activity.tokensRead")}</dt>
              <dd>{tokens(totals.inputTokens + totals.cacheReadTokens + totals.cacheWriteTokens)}</dd>
            </div>
            <div>
              <dt>{t("activity.tokensWritten")}</dt>
              <dd>{tokens(totals.outputTokens)}</dd>
            </div>
          </dl>
        </div>
      ))}
    </section>
  );
}

function Filters({ data, formats, shape, project, onChange }: { data: ActivityData; formats: readonly FormatLike[]; shape: string; project: string; onChange: (name: "shape" | "project", value: string) => void }) {
  // A filter picked from a link keeps its option, even when nothing of it is listed now.
  const shapes = shape && !data.shapes.some((s) => s.id === shape) ? [...data.shapes, { id: shape, label: shape }] : data.shapes;
  const projects = project && !data.projects.some((p) => p.id === project) ? [...data.projects, { id: project, title: t("activity.thisProject") }] : data.projects;
  return (
    <div className="act-filters" role="group" aria-label={t("activity.filter")}>
      <select className="ipt" aria-label={t("activity.shape")} value={shape} onChange={(e) => onChange("shape", e.target.value)}>
        <option value="">{t("activity.allShapes")}</option>
        {shapes.map((s) => (
          <option key={s.id} value={s.id}>
            {shapeWords(formats, s.id, s.label)}
          </option>
        ))}
      </select>
      <select className="ipt" aria-label={t("activity.project")} value={project} onChange={(e) => onChange("project", e.target.value)}>
        <option value="">{t("activity.allProjects")}</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </select>
    </div>
  );
}

function MakingRow({ thing, formats }: { thing: ActivityMaking; formats: readonly FormatLike[] }) {
  const so = duration(thing.seconds);
  const lead = thing.status === "running" ? t("activity.makingSoFar", { so }) : thing.status === "waiting" ? t("activity.waiting") : t("activity.waitingToStart");
  const words = [lead, thing.waiting?.words ?? thing.step].filter(Boolean).join(" · ");
  const maker = thing.maker ? [thing.maker.agent, thing.maker.model, thing.maker.effort && t("activity.effort", { effort: thing.maker.effort })].filter(Boolean).join(", ") : undefined;
  const title = thing.title ?? t("activity.aThing", { what: lookFor(formats, thing.shape).label });
  const href = linkOf(thing.open);
  return (
    <div className="act-mk">
      <Making
        state={thing.status === "running" ? "making" : "waiting"}
        title={title}
        text={words}
        lead={<FormatTile id={thing.shape} formats={formats} size="sm" />}
        {...(thing.status === "running" && thing.progress > 0 ? { progress: thing.progress, progressLabel: t("activity.progress", { title, pct: Math.round(thing.progress * 100) }) } : {})}
      />
      <div className="act-mk-meta">
        <span>{[thing.project?.title, maker && t("activity.onMaker", { maker })].filter(Boolean).join(" · ")}</span>
        {href && (
          <Link className={OUTLINE_BUTTON} to={href}>
            {t("activity.open")}
          </Link>
        )}
      </div>
    </div>
  );
}

/** Why there are no turns to show, when it is the connector. */
function ConnectorWords({ data }: { data: ActivityData }) {
  if (data.connector === "notSetUp")
    return (
      <p className="notice">
        {t("activity.notSetUp")} <Link to="/settings#advanced">{t("activity.settingsAdvanced")}</Link> {t("activity.notSetUpHow")}
      </p>
    );
  if (data.connector === "unreachable")
    return (
      <p className="notice warn">
        {t("activity.unreachable")}
      </p>
    );
  if (data.log === "off")
    return (
      <p className="notice">
        {t("activity.logOff")} <code>OPENSOURCEBOOK_USAGE_LOG</code> {t("activity.logOffWhere")}
      </p>
    );
  return null;
}

const ENDED = (): Record<ActivityTurn["outcome"], string> => ({ done: t("activity.done"), stopped: t("activity.stopped"), failed: t("activity.didntFinish") });

/** The finished turns: a plain table on a computer, stacked rows on a phone (activity.css). */
function TurnTable({ turns, formats }: { turns: ActivityTurn[]; formats: readonly FormatLike[] }) {
  return (
    <div className="act-tablewrap card">
      <table className="act-table">
        <thead>
          <tr>
            <th scope="col">{t("activity.when")}</th>
            <th scope="col">{t("activity.whatFor")}</th>
            <th scope="col">{t("activity.agent")}</th>
            <th scope="col" className="num">
              {t("activity.took")}
            </th>
            <th scope="col" className="num">
              {t("activity.tokensRead")}
            </th>
            <th scope="col" className="num">
              {t("activity.tokensWritten")}
            </th>
            <th scope="col" className="num">
              {t("activity.toolCalls")}
            </th>
            <th scope="col">{t("activity.howEnded")}</th>
          </tr>
        </thead>
        <tbody>
          {turns.map((turn) => (
            <TurnRow key={turn.turnId} turn={turn} formats={formats} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TurnRow({ turn, formats }: { turn: ActivityTurn; formats: readonly FormatLike[] }) {
  const href = linkOf(turn.open);
  const what = turn.shape ? shapeWords(formats, turn.shape) : t("activity.anAgentTurn");
  const kind = turn.review ? t("activity.freshLook", { what }) : what;
  const title = turn.title ?? (turn.shape ? t("activity.aThing", { what: kind }) : t("activity.notNamed"));
  const read = (turn.inputTokens ?? 0) + (turn.cacheReadTokens ?? 0) + (turn.cacheWriteTokens ?? 0);
  const anyRead = turn.inputTokens !== undefined || turn.cacheReadTokens !== undefined || turn.cacheWriteTokens !== undefined;
  const spec = [turn.model, turn.effort && t("activity.effort", { effort: turn.effort })].filter(Boolean).join(" · ");
  return (
    <tr>
      <td data-label={t("activity.when")} className="act-when">
        <time dateTime={turn.at} title={new Date(turn.at).toLocaleString()}>
          {when(turn.at)}
        </time>
      </td>
      <td data-label={t("activity.whatFor")} className="act-what">
        <span className="act-what-in">
          {turn.shape && <FormatTile id={turn.shape} formats={formats} size="sm" />}
          <span className="act-two">
            {href ? <Link to={href}>{title}</Link> : <b>{title}</b>}
            <span>{[turn.title || !turn.shape ? kind : undefined, turn.project?.title].filter(Boolean).join(" · ")}</span>
          </span>
        </span>
      </td>
      <td data-label={t("activity.agent")}>
        <span className="act-two">
          <b>{turn.agentLabel ?? turn.agent}</b>
          {spec && <span>{spec}</span>}
        </span>
      </td>
      <td data-label={t("activity.took")} className="num">
        <span className="act-ph">{t("activity.tookPh")} </span>
        {duration(turn.seconds)}
      </td>
      <td data-label={t("activity.tokensRead")} className="num">
        {anyRead ? (
          <span className="act-two">
            <span className="act-strong">
              {tokens(read)}
              <span className="act-ph"> {t("activity.tokensReadPh")}</span>
            </span>
            {turn.cacheReadTokens ? <span>{t("activity.fromCache", { n: tokens(turn.cacheReadTokens) })}</span> : null}
          </span>
        ) : (
          <NotReported what={t("activity.tokensReadPh")} />
        )}
      </td>
      <td data-label={t("activity.tokensWritten")} className="num">
        {turn.outputTokens !== undefined ? (
          <>
            {tokens(turn.outputTokens)}
            <span className="act-ph"> {t("activity.tokensWrittenPh")}</span>
          </>
        ) : (
          <NotReported what={t("activity.tokensWrittenPh")} />
        )}
      </td>
      <td data-label={t("activity.toolCalls")} className="num">
        {turn.toolCalls}
        <span className="act-ph"> {turn.toolCalls === 1 ? t("activity.toolCallOne") : t("activity.toolCallMany")}</span>
      </td>
      <td data-label={t("activity.howEnded")}>
        <span className={`act-end ${turn.outcome}`}>{ENDED()[turn.outcome]}</span>
      </td>
    </tr>
  );
}

/** A count the agent did not report: the column says what on a computer, the words do on a phone. */
function NotReported({ what }: { what: string }) {
  return (
    <span className="act-none">
      <span className="act-dt">{t("activity.notReported")}</span>
      <span className="act-ph">{t("activity.whatNotReported", { what })}</span>
    </span>
  );
}

/** A shape in words: the format's own label, "chat" for a chat reply, else the id as it came. */
function shapeWords(formats: readonly FormatLike[], id: string, fallback?: string): string {
  if (id === "chat") return t("activity.chatReply");
  const look = lookFor(formats, id);
  return look.label !== id ? look.label : (fallback ?? id);
}

/** The newer page first, then the older ones, each turn once. */
function merged(newest: ActivityTurn[], older: ActivityTurn[]): ActivityTurn[] {
  const seen = new Set(newest.map((turn) => turn.turnId));
  return [...newest, ...older.filter((turn) => !seen.has(turn.turnId))];
}

function startOfToday(): string {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  return day.toISOString();
}

/** The time today, else the day and the time. */
function when(iso: string): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const today = new Date();
  if (at.toDateString() === today.toDateString()) return time;
  return `${at.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
}
