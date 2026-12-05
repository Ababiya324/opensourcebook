import { useEffect, useRef, useState, type Ref, type RefObject } from "react";
import { Link } from "react-router";
import type { PlanView, SourceDetail } from "../api/types";
import { sourceKind } from "../api/measure";
import { useApi, useFormats } from "../app/context";
import { LoadState } from "../app/Status";
import { useLoad } from "../app/useLoad";
import { FormatTile } from "../design/FormatTile";
import { Icon } from "../design/Icon";
import { RenameSource } from "../sources/SourceActions";
import { kindIcon } from "../sources/kindWords";
import { extractionText, readMark } from "../sources/sourceText";
import { markSpan, writeSpot, type Spot } from "./spot";
import { Markdown } from "../sources/MarkdownText";
import { PaperText } from "../sources/PaperText";
import { looksLikeMarkdown } from "../sources/mdBlocks";
import { viewerIcon } from "../sources/viewers";
import { SourceBody, ViewSwitch, useSourceView } from "../sources/viewers/SourceViews";
import { EmailHeaderCard, parseEmailHeaders, senderName } from "../sources/viewers/EmailHeaderCard";
import { MathSourceText, hasRichMarkup } from "../sources/viewers/MathSourceText";
import { SavedFilesBar } from "../sources/viewers/SavedFilesBar";
import { savedFiles } from "../sources/viewers/savedFiles";
import { Transcript } from "../sources/viewers/Transcript";
import { t } from "../strings";

interface ReaderProps {
  sourceId: string;
  views: PlanView[];
  onClose?: () => void;
  spot?: Spot;
  /** The source's name changed here, so lists showing it read it again. */
  onRenamed?: () => void;
  /** The project's sources, which a note's `[[link]]` is matched against by title. */
  sources?: ReadonlyArray<{ id: string; title: string }>;
  /** Opens another source of the project (a `[[link]]` to it). */
  onOpenSource?: (id: string) => void;
  /** It fills a page of its own (`/sources/:id?full=1`), so it offers no way to open it there. */
  full?: boolean;
}

/**
 * A source opened beside the chat. One header for every kind: back to
 * Sources (and the source on a page of its own), its kind, name and how
 * long it is, the switch between its own view and its text, and the files
 * kept for it with the original. Below, the source as itself (its pages,
 * player and transcript, table, conversation or note; `sources/viewers/`)
 * or its text, on paper. A cited spot is marked and scrolled into view;
 * within it, the quoted words when they are found. An email's headers sit
 * in a card above its body, and a note's `[[link]]` to another source of
 * the project opens it.
 */
export function SourceReader(props: ReaderProps) {
  const client = useApi();
  const detail = useLoad(() => client.getSource(props.sourceId), [client, props.sourceId]);
  return (
    <section className="col reader" aria-label={t("sourceReader.source")}>
      {detail.data ? (
        <Reader {...props} detail={detail.data} reload={() => void detail.reload()} />
      ) : (
        <div className="sc">
          <LoadState loading={detail.loading} error={detail.error} what={t("sourceReader.loadWhat")} />
        </div>
      )}
    </section>
  );
}

/** The address of a source on a page of its own, open at the same cited spot. */
function fullPage(id: string, spot: Spot | undefined): string {
  const params = new URLSearchParams();
  if (spot) {
    const words = spot.charEnd > spot.charStart && spot.charEnd < Number.MAX_SAFE_INTEGER;
    writeSpot(params, { ...(words ? { charStart: spot.charStart, charEnd: spot.charEnd } : {}), ...(spot.page ? { page: spot.page } : {}), ...(spot.startMs !== undefined ? { startMs: spot.startMs } : {}) }, spot.quote, spot.n);
  }
  params.set("full", "1");
  return `/sources/${id}?${params}`;
}

function Reader({ detail, reload, views, onClose, spot, onRenamed, sources, onOpenSource, full }: ReaderProps & { detail: SourceDetail; reload: () => void }) {
  const client = useApi();
  const formats = useFormats();
  const mark = useRef<HTMLElement>(null);
  const [showUsed, setShowUsed] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const { source, extraction } = detail;
  const used = views.flatMap((v) => v.items.filter((i) => i.sources.some((s) => s.sourceId === source.id)).map((item) => ({ item, plan: v.plan })));
  const text = extraction.text ?? "";
  const marked = spot ? markSpan(text, spot) : undefined;
  const title = source.title;
  const removed = source.removedAt !== undefined;
  const partly = readMark({ status: extraction.status, accessLevel: extraction.accessLevel });
  const view = useSourceView(
    {
      source,
      extraction,
      text,
      ...(source.uploadId ? { fileUrl: client.sourceFileUrl(source.id) } : {}),
      ...(spot?.page ? { page: spot.page } : {}),
      ...(spot?.startMs !== undefined ? { startMs: spot.startMs } : {}),
      ...(spot?.quote ? { quote: spot.quote } : {}),
    },
    marked?.join("-") ?? "",
  );
  // The real files kept for a source read from a link, and a podcast episode's audio.
  const kept = savedFiles(extraction, title);
  // Where it came from: its link, or the file it was uploaded as, kept by the engine.
  const file = source.url ?? (source.uploadId ? client.sourceFileUrl(source.id) : undefined);
  // The engine sends an uploaded file as a download unless it is a picture, sound, video or PDF.
  const downloads = source.url === undefined && source.uploadId !== undefined && !/^(image|audio|video|pdf)|^(image|audio|video)\/|\/pdf$/i.test(extraction.kind || source.kind);
  const email = parseEmailHeaders(text);
  const from = email ? senderName(email.headers) : undefined;
  const icon = view.viewer ? viewerIcon(view.viewer, view.ctx) : email ? "mail" : kindIcon(source.kind);
  const status = extraction.status === "ready" ? (partly ? partly.toLowerCase() : t("sourceReader.read")) : extractionText(extraction.status).text.toLowerCase();
  const meta = [from ? t("sourceReader.email") : sourceKind(source), from ? t("sourceReader.from", { from }) : undefined, status].filter(Boolean).join(" · ");
  const cite = spot?.n !== undefined ? { cite: spot.n } : {};
  const links = { ...(sources ? { sources } : {}), ...(onOpenSource ? { onOpenSource } : {}) };

  const paper = (plain: boolean) => (
    <div className="paper">
      {text ? <SourceText text={text} title={title} kind={source.kind} marked={marked} mark={mark} plain={plain} {...cite} {...links} /> : <p className="body">{t("sourceReader.noText")}</p>}
      <ScrollTo target={mark} when={marked?.join("-")} />
    </div>
  );

  return (
    <>
      <header className="rd-head">
        <div className="rd-nav">
          {onClose && (
            <button className="rd-back" type="button" title={t("sourceReader.backToSources")} onClick={onClose}>
              <Icon name="back" />
              {t("sourceReader.sources")}
            </button>
          )}
          <span className="sp" />
          {used.length > 0 && (
            <button className="usedby" type="button" aria-expanded={showUsed} onClick={() => setShowUsed(!showUsed)}>
              {used.length === 1 ? t("sourceReader.usedByOne", { n: used.length }) : t("sourceReader.usedByMany", { n: used.length })}
              <Icon name="down" />
            </button>
          )}
          {!full && (
            <Link className="ib" to={fullPage(source.id, spot)} aria-label={t("sourceReader.ownPage")} title={t("sourceReader.ownPage")}>
              <Icon name="expand" />
            </Link>
          )}
        </div>
        <div className="rd-id">
          <span className="rd-tile">
            <Icon name={icon} />
          </span>
          <div className="rtitle">
            {renaming ? (
              <RenameSource
                className="ttl"
                source={{ ...source, status: extraction.status }}
                onDone={(renamed) => {
                  setRenaming(false);
                  if (!renamed) return;
                  reload();
                  onRenamed?.();
                }}
              />
            ) : removed ? (
              <h2 className="ttl">{title}</h2>
            ) : (
              <h2 className="ttl">
                <button type="button" title={t("sourceReader.rename")} onClick={() => setRenaming(true)}>
                  {title}
                </button>
              </h2>
            )}
            <small className="rmeta">{meta}</small>
          </div>
          <ViewSwitch view={view} />
        </div>
        <SavedFilesBar files={kept} {...(file ? { originalUrl: file, originalDownloads: downloads } : {})} />
        {removed && (
          <div className="notice" role="status">
            {t("sourceReader.removed")}
          </div>
        )}
        {extraction.errorMessage && <div className="notice error">{extraction.errorMessage}</div>}
        {extraction.limitations && extraction.limitations.length > 0 && (
          <div className="notice warn">
            <div>
              {t("sourceReader.couldNotRead")}
              {extraction.limitations.length === 1 ? (
                <>: {extraction.limitations[0]}</>
              ) : (
                <ul>
                  {extraction.limitations.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
        {showUsed && (
          <div className="used">
            {used.map(({ item, plan }) => (
              <Link key={item.id} to={item.outputId ? `/outputs/${item.outputId}` : `/projects/${plan.projectId}?plan=${plan.id}`}>
                <FormatTile id={item.type} formats={formats} size="sm" />
                <span className="nm">{item.title}</span>
                <small>{plan.title || t("sourceReader.untitledPlan")}</small>
              </Link>
            ))}
          </div>
        )}
      </header>
      <div className={`sc rd-body${view.viewer && (view.viewer.mode === "above-text" || view.tab === "view") ? ` rd-${view.viewer.id}` : ""}`}>
        <SourceBody
          view={view}
          paper={paper}
          transcript={(marks, seek, now) => (
            <div className="paper">
              <Transcript text={text} marks={marks} now={now} seek={seek} marked={marked} mark={mark} {...cite} />
              <ScrollTo target={mark} when={marked?.join("-")} />
            </div>
          )}
          {...links}
        />
      </div>
    </>
  );
}

interface SourceTextProps {
  text: string;
  title: string;
  kind: string;
  marked: [number, number] | undefined;
  mark: Ref<HTMLElement>;
  /** The view beside the text draws its maths and links, so here it is drawn as it was read. */
  plain: boolean;
  cite?: number;
  sources?: ReadonlyArray<{ id: string; title: string }>;
  onOpenSource?: (id: string) => void;
}

/**
 * A source's text as the reader draws it. An email's leading headers go in a
 * card above its body, the cited spot moved with the body (a spot in the
 * headers keeps the whole text). Maths and `[[links]]` are drawn while no
 * spot is marked, since marking works on the plain text; else Markdown, else
 * the text as paper.
 */
function SourceText(props: SourceTextProps) {
  const { text, marked } = props;
  const email = parseEmailHeaders(text);
  const from = email && text.endsWith(email.body) ? text.length - email.body.length : undefined;
  if (email && from !== undefined && (!marked || marked[0] >= from))
    return (
      <div className="rd-email">
        <EmailHeaderCard headers={email.headers} />
        <TextBody {...props} text={email.body} marked={marked && [marked[0] - from, marked[1] - from]} />
      </div>
    );
  return <TextBody {...props} />;
}

function TextBody({ text, title, kind, marked, mark, cite, plain, sources, onOpenSource }: SourceTextProps) {
  if (!text) return <p className="body">{t("sourceReader.noText")}</p>;
  if (!marked && !plain && hasRichMarkup(title, kind, text)) return <MathSourceText text={text} {...(sources ? { sources } : {})} {...(onOpenSource ? { onOpenSource } : {})} />;
  if (looksLikeMarkdown(title, kind, text)) return <Markdown text={text} {...(marked ? { marked } : {})} mark={mark} {...(cite !== undefined ? { cite } : {})} />;
  return <PaperText text={text} marked={marked} mark={mark} title={title} {...(cite !== undefined ? { cite } : {})} />;
}

/**
 * Brings the marked spot into the middle of the reader (its top, when it is
 * taller than the reader), and again a moment later: the panel may still be
 * settling into its place beside the chat when the spot is first drawn.
 */
function ScrollTo({ target, when }: { target: RefObject<HTMLElement | null>; when?: string }) {
  useEffect(() => {
    if (!when) return;
    const go = (smooth: boolean) => {
      const el = target.current;
      const box = el?.closest<HTMLElement>(".sc");
      if (!el || !box) return void el?.scrollIntoView?.({ block: "center" });
      const r = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const off = r.height > b.height * 0.8 ? r.top - b.top - 24 : r.top - b.top - (b.height - r.height) / 2;
      if (Math.abs(off) > 12) box.scrollTo?.({ top: box.scrollTop + off, behavior: smooth ? "smooth" : "auto" });
    };
    const frame = requestAnimationFrame(() => go(true));
    const again = window.setTimeout(() => go(false), 450);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(again);
    };
  }, [target, when]);
  return null;
}
