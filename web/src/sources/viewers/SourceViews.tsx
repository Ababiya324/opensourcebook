import { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useApi } from "../../app/context";
import { Segmented } from "../../design/ui";
import { viewerFor } from "./index";
import { findTimes, type TimeMark } from "./timestamps";
import type { SourcePlayer, SourceViewer, ViewerContext } from "./types";
import { useFileType } from "./useFileType";
import "./viewers.css";
import "./rich-viewers.css";
import { t } from "../../strings";

/** What the reader needs to draw a source with its viewer (`useSourceView`). */
export interface SourceView {
  /** The viewer that shows it; undefined when it is its text alone. */
  viewer: SourceViewer | undefined;
  /** What the viewer is given, with the file's type once it is known. */
  ctx: ViewerContext;
  /** Which side of the switch shows, for a viewer drawn in the text's place. */
  tab: "view" | "text";
  setTab: (tab: "view" | "text") => void;
  player: RefObject<SourcePlayer | null>;
  /** The times written in a recording's transcript; empty for anything that does not play. */
  marks: readonly TimeMark[];
  /** Moves the player to a time, in seconds. */
  seek: (seconds: number) => void;
  /** Where the player is, in seconds, once it is known. */
  now: number | undefined;
  setNow: (seconds: number) => void;
}

/**
 * Picks the viewer that shows a source (`index.ts`) and keeps the switch
 * between it and the text. The text shows first when the source was opened
 * at cited words, so the mark is seen; the pick holds until the source or
 * its cited spot changes.
 *
 * An uploaded file's type is asked of the file only when no viewer matched
 * without it (the engine names a PDF or a spreadsheet, not a picture or a
 * recording).
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useSourceView(ctx: ViewerContext, cited: string): SourceView {
  const client = useApi();
  const known = viewerFor(ctx);
  const fileType = useFileType(client, known === undefined && ctx.fileUrl !== undefined ? ctx.source.id : undefined);
  const full = fileType ? { ...ctx, fileType } : ctx;
  const viewer = known ?? (fileType ? viewerFor(full) : undefined);
  const player = useRef<SourcePlayer | null>(null);
  const seeks = viewer?.mode === "above-text" && viewer.seeks === true;
  const marks = useMemo(() => (seeks ? findTimes(ctx.text) : []), [seeks, ctx.text]);
  const [time, setTime] = useState<{ id: string; seconds: number }>();
  const now = time?.id === ctx.source.id ? time.seconds : ctx.startMs !== undefined ? ctx.startMs / 1000 : undefined;
  const id = ctx.source.id;
  const setNow = useCallback((seconds: number) => setTime({ id, seconds }), [id]);
  const seek = useCallback(
    (seconds: number) => {
      setNow(seconds);
      player.current?.seek(seconds);
    },
    [setNow],
  );
  const spotKey = `${id}:${cited}`;
  const [pick, setPick] = useState<{ key: string; tab: "view" | "text" }>();
  const tab = pick?.key === spotKey ? pick.tab : cited ? "text" : "view";
  const setTab = useCallback((t: "view" | "text") => setPick({ key: spotKey, tab: t }), [spotKey]);
  return { viewer, ctx: full, tab, setTab, player, marks, seek, now, setNow };
}

/** The switch between a source's own view and its text, for a viewer drawn in the text's place. */
export function ViewSwitch({ view }: { view: SourceView }) {
  const { viewer } = view;
  if (viewer?.mode !== "tabs") return null;
  return (
    <div className="vw-switch">
      <Segmented
        label={t("sourceViewer.show")}
        options={[
          { value: "view", label: viewer.label },
          { value: "text", label: t("sourceViewer.text") },
        ]}
        value={view.tab}
        onChange={view.setTab}
      />
    </div>
  );
}

/**
 * The source as the reader shows it: the viewer above the text (a picture,
 * a player with its transcript below, whose times move it), or in its place
 * by the switch. A source with no viewer is its text alone.
 */
export function SourceBody({ view, paper, transcript, sources, onOpenSource }: {
  view: SourceView;
  /** The text as the reader draws it; `plain` when the view beside it already draws its maths and links. */
  paper: (plain: boolean) => ReactNode;
  /** A recording's transcript, its times as buttons that move the player. */
  transcript: (marks: readonly TimeMark[], seek: (seconds: number) => void, now: number | undefined) => ReactNode;
  sources?: ReadonlyArray<{ id: string; title: string }>;
  onOpenSource?: (id: string) => void;
}) {
  const { viewer, ctx } = view;
  if (!viewer) return <>{paper(false)}</>;
  const shown = (
    <viewer.View
      key={`${ctx.source.id}:${ctx.page ?? ""}:${ctx.startMs ?? ""}:${ctx.quote ?? ""}`}
      {...ctx}
      player={view.player}
      onTime={view.setNow}
      {...(sources ? { sources } : {})}
      {...(onOpenSource ? { onOpenSource } : {})}
    />
  );
  if (viewer.mode === "above-text")
    return (
      <>
        <div className={`vw-above vw-${viewer.id}`}>{shown}</div>
        {view.marks.length > 0 ? transcript(view.marks, view.seek, view.now) : paper(false)}
      </>
    );
  return view.tab === "view" ? <div className={`vw-view vw-${viewer.id}`}>{shown}</div> : <>{paper(viewer.drawsText === true)}</>;
}
