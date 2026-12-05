import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Icon } from "../../design/Icon";
import { loadPdfjs, openPdf, type PdfLib } from "./pdf/loadPdf";
import { findQuote, pageText, piecesOf, type PageItem } from "./pdf/pdfQuote";
import type { ViewerProps } from "./types";
import "./pdf/pdf.css";
import { t } from "../../strings";

/** The zoom steps, as a share of the page fitted to the reader's width. */
const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
/** The widest a page is drawn when fitted, as a share of its own size, so a wide window does not blow a page up. */
const MAX_FIT = 1.6;
/** The room kept beside a page, in pixels. */
const GUTTER = 32;

interface Size {
  width: number;
  height: number;
}

type Loaded = { lib: PdfLib; pdf: PDFDocumentProxy; sizes: Size[] };

/**
 * An uploaded PDF as its pages, one under another, drawn by pdf.js as they
 * come near the view and let go far from it, each with its words on top so
 * they can be selected. It opens at the page a cite names; the words the
 * cite quotes are found on that page and marked (a scanned page with no
 * words just opens). A dark bar at the foot says which page is in view,
 * zooms, and brings the cited spot back.
 */
export function PdfViewer({ source, fileUrl, page, quote }: ViewerProps) {
  const [doc, setDoc] = useState<Loaded | "failed">();
  const scroller = useRef<HTMLDivElement>(null);
  const pages = useRef<Array<HTMLDivElement | null>>([]);
  const hit = useRef<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [current, setCurrent] = useState(page ?? 1);
  const [near, setNear] = useState<ReadonlySet<number>>(() => new Set());
  const anchor = useRef<{ page: number; within: number } | undefined>(undefined);
  const opened = useRef(false);

  useEffect(() => {
    if (!fileUrl) return;
    let live = true;
    let task: ReturnType<typeof openPdf> | undefined;
    loadPdfjs()
      .then(async (lib) => {
        task = openPdf(lib, fileUrl);
        const pdf = await task.promise;
        const sizes = await Promise.all(
          Array.from({ length: pdf.numPages }, async (_, i) => {
            const v = (await pdf.getPage(i + 1)).getViewport({ scale: 1 });
            return { width: v.width, height: v.height };
          }),
        );
        if (live) setDoc({ lib, pdf, sizes });
      })
      .catch(() => {
        if (live) setDoc("failed");
      });
    return () => {
      live = false;
      void task?.destroy();
    };
  }, [fileUrl]);

  const loaded = doc && doc !== "failed" ? doc : undefined;

  // The reader's width, which a fitted page fills.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [loaded]);

  const widest = loaded ? Math.max(...loaded.sizes.map((s) => s.width)) : 1;
  const fit = width > 0 ? Math.min(MAX_FIT, Math.max(0.2, (width - GUTTER) / widest)) : 1;
  const scale = fit * zoom;
  const count = loaded?.sizes.length ?? 0;
  const cited = page !== undefined && page >= 1 && page <= count ? page : undefined;

  // Which pages are near the view, and so drawn; every page when the browser cannot say.
  const watching = typeof IntersectionObserver !== "undefined";
  useEffect(() => {
    const root = scroller.current;
    if (!loaded || !root || !watching) return;
    const watch = new IntersectionObserver(
      (entries) =>
        setNear((was) => {
          const next = new Set(was);
          for (const e of entries) {
            const i = Number((e.target as HTMLElement).dataset.index);
            if (e.isIntersecting) next.add(i);
            else next.delete(i);
          }
          return next;
        }),
      { root, rootMargin: "150% 0px" },
    );
    for (const el of pages.current) if (el) watch.observe(el);
    return () => watch.disconnect();
  }, [loaded, watching]);

  const toPage = useCallback((n: number, smooth: boolean) => {
    const box = scroller.current;
    const el = pages.current[n - 1];
    if (box && el) box.scrollTo?.({ top: el.offsetTop - 12, behavior: smooth ? "smooth" : "auto" });
  }, []);

  const toHit = useCallback((smooth: boolean) => {
    const box = scroller.current;
    const el = hit.current;
    if (!box || !el?.isConnected) return false;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    box.scrollTo?.({ top: box.scrollTop + r.top - b.top - (b.height - r.height) / 2, behavior: smooth ? "smooth" : "auto" });
    return true;
  }, []);

  // It opens at the cited page, once the pages have their sizes.
  useLayoutEffect(() => {
    if (!loaded || width === 0 || opened.current) return;
    opened.current = true;
    if (cited) toPage(cited, false);
  }, [loaded, width, cited, toPage]);

  // A new zoom keeps the same place on the same page in view.
  useLayoutEffect(() => {
    const box = scroller.current;
    const at = anchor.current;
    if (!box || !at) return;
    anchor.current = undefined;
    const el = pages.current[at.page - 1];
    if (el) box.scrollTop = el.offsetTop + at.within * el.offsetHeight - 12;
  }, [scale]);

  const zoomBy = (step: number) => {
    const i = ZOOMS.findIndex((z) => z >= zoom - 1e-6);
    const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? ZOOMS.length - 1 : i) + step))]!;
    if (next === zoom) return;
    const box = scroller.current;
    const el = pages.current[current - 1];
    if (box && el) anchor.current = { page: current, within: Math.max(0, (box.scrollTop + 12 - el.offsetTop) / Math.max(1, el.offsetHeight)) };
    setZoom(next);
  };

  const onScroll = () => {
    const box = scroller.current;
    if (!box) return;
    // The page in view is the one across the middle of the view.
    const line = box.scrollTop + box.clientHeight / 2;
    let at = 1;
    pages.current.forEach((el, i) => {
      if (el && el.offsetTop <= line) at = i + 1;
    });
    setCurrent(at);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "+" || e.key === "=") zoomBy(1);
    else if (e.key === "-") zoomBy(-1);
    else return;
    e.preventDefault();
  };

  const onFound = useCallback(
    (el: HTMLElement | null) => {
      const first = hit.current === null;
      hit.current = el;
      // The cited words are brought into view when first found, not again as the page is drawn anew.
      if (el && first) requestAnimationFrame(() => toHit(true));
    },
    [toHit],
  );

  if (!fileUrl) return null;
  if (doc === "failed")
    return (
      <div className="pdf pdf-failed" role="status">
        <p>{t("sourceViewer.pdfFailed")}</p>
        <a href={fileUrl} target="_blank" rel="noreferrer">
          {t("sourceViewer.openFile")}
        </a>
      </div>
    );
  return (
    <div className="pdf" role="region" aria-label={t("sourceViewer.pdfOf", { title: source.title })}>
      <div className="pdf-scroll" ref={scroller} tabIndex={0} onScroll={onScroll} onKeyDown={onKey} aria-label={t("sourceViewer.pages")} aria-busy={!loaded}>
        {!loaded && <p className="pdf-wait">{t("sourceViewer.opening")}</p>}
        {loaded?.sizes.map((size, i) => (
          <PdfPage
            key={i}
            lib={loaded.lib}
            pdf={loaded.pdf}
            index={i}
            size={size}
            scale={scale}
            near={!watching || near.has(i)}
            keep={(el) => void (pages.current[i] = el)}
            {...(cited === i + 1 && quote ? { quote, onFound } : {})}
          />
        ))}
      </div>
      {loaded && (
        <div className="pdf-bar" role="toolbar" aria-label={t("sourceViewer.pageAndZoom")}>
          <span className="pdf-at" aria-live="polite">
            {current} / {count}
          </span>
          <span className="pdf-sep" />
          <button type="button" aria-label={t("sourceViewer.zoomOut")} onClick={() => zoomBy(-1)} disabled={zoom <= ZOOMS[0]!}>
            <Icon name="minus" />
          </button>
          <span className="pdf-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label={t("sourceViewer.zoomIn")} onClick={() => zoomBy(1)} disabled={zoom >= ZOOMS[ZOOMS.length - 1]!}>
            <Icon name="plus" />
          </button>
          {cited && (
            <>
              <span className="pdf-sep" />
              <button type="button" className="pdf-cited" onClick={() => toHit(true) || toPage(cited, true)}>
                <span className="pdf-dot" aria-hidden="true" />
                {t("sourceViewer.citedSpot")}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One page: a box of its size, drawn (its picture and its words on top)
 * only while it is near the view. Given `quote`, the quoted words are
 * found in its words and marked, and `onFound` is told where (or null).
 */
function PdfPage({ lib, pdf, index, size, scale, near, quote, onFound, keep }: {
  lib: PdfLib;
  pdf: PDFDocumentProxy;
  index: number;
  size: Size;
  scale: number;
  near: boolean;
  quote?: string;
  onFound?: (el: HTMLElement | null) => void;
  keep: (el: HTMLDivElement | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const words = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const paint = canvas.current;
    const layer = words.current;
    if (!near || !paint || !layer) return;
    let live = true;
    let stop = () => {};
    void (async () => {
      try {
        const p = await pdf.getPage(index + 1);
        if (!live) return;
        const viewport = p.getViewport({ scale });
        const ratio = window.devicePixelRatio || 1;
        paint.width = Math.floor(viewport.width * ratio);
        paint.height = Math.floor(viewport.height * ratio);
        const render = p.render({ canvas: paint, viewport, ...(ratio !== 1 ? { transform: [ratio, 0, 0, ratio, 0, 0] } : {}) });
        stop = () => render.cancel();
        const content = await p.getTextContent();
        if (!live) return;
        layer.replaceChildren();
        const text = new lib.TextLayer({ textContentSource: content, container: layer, viewport });
        stop = () => {
          render.cancel();
          text.cancel();
        };
        await Promise.all([text.render(), render.promise]);
        if (!live || !quote) return;
        const items = content.items.filter((item) => "str" in item) as PageItem[];
        const { text: all, spans } = pageText(items);
        const at = findQuote(all, quote);
        if (!at) return onFound?.(null);
        const marks = piecesOf(spans, at).map(([k, from, to]) => markIn(text.textDivs[k], from, to));
        onFound?.(marks.find((m) => m !== undefined) ?? null);
      } catch {
        // A page whose drawing was stopped (it left the view, or the zoom changed) is drawn again when it comes back.
      }
    })();
    return () => {
      live = false;
      stop();
    };
  }, [lib, pdf, index, scale, near, quote, onFound]);

  const box = { width: Math.floor(size.width * scale), height: Math.floor(size.height * scale), "--total-scale-factor": scale } as CSSProperties;
  return (
    <div ref={keep} className="pdf-page" data-index={index} role="group" aria-label={t("sourceViewer.page", { n: index + 1 })} style={box}>
      {near && (
        <>
          <canvas ref={canvas} aria-hidden="true" />
          <div ref={words} className="pdf-words" />
        </>
      )}
    </div>
  );
}

/** Marks the part of one piece of a page's words from `from` to `to`; the mark, or undefined when the piece is not drawn. */
function markIn(div: HTMLElement | undefined, from: number, to: number): HTMLElement | undefined {
  const text = div?.textContent;
  if (!div || !text) return undefined;
  const mark = document.createElement("mark");
  mark.className = "pdf-hit";
  mark.textContent = text.slice(from, to);
  div.replaceChildren(text.slice(0, from), mark, text.slice(to));
  return mark;
}
