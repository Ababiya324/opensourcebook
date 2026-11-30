import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { useApi } from "../../app/context";
import { Segmented } from "../../design/ui";
import { viewerFor } from "./index";
import { TimeLinks } from "./TimeLinks";
import { findTimes } from "./timestamps";
import type { SourcePlayer, ViewerContext } from "./types";
import { useFileType } from "./useFileType";
import "./viewers.css";
import "./rich-viewers.css";

/** Draws the text from `from` to `to`: the reader's text hands each piece it draws to one. */
type Decorate = (from: number, to: number) => ReactNode;

/**
 * A source's text with the viewer that shows it (`index.ts`): above the
 * text (a picture, a player whose times in the text move it), or in its
 * place with a switch between the two. The text shows first when the source
 * was opened at cited words, so the mark is seen. A source with no viewer is
 * its text alone.
 *
 * An uploaded file's type is asked of the file only when no viewer matched
 * without it (the engine names a PDF or a spreadsheet, not a picture or a
 * recording).
 */
export function SourceViews({ ctx, cited, paper }: {
  ctx: ViewerContext;
  /** The cited words marked in the text, as `start-end`; empty when none are. */
  cited: string;
  /** The text as the reader draws it, with each piece drawn by `decorate` when it is given. */
  paper: (decorate?: Decorate) => ReactNode;
}) {
  const client = useApi();
  const known = viewerFor(ctx);
  const fileType = useFileType(client, known === undefined && ctx.fileUrl !== undefined ? ctx.source.id : undefined);
  const full = fileType ? { ...ctx, fileType } : ctx;
  const viewer = known ?? (fileType ? viewerFor(full) : undefined);
  const player = useRef<SourcePlayer | null>(null);
  const seeks = viewer?.mode === "above-text" && viewer.seeks === true;
  const seek = useCallback((seconds: number) => player.current?.seek(seconds), []);
  const marks = useMemo(() => (seeks ? findTimes(ctx.text) : []), [seeks, ctx.text]);
  const decorate: Decorate | undefined = marks.length > 0 ? (from, to) => <TimeLinks text={ctx.text} marks={marks} from={from} to={to} seek={seek} /> : undefined;
  // The switch's pick holds until the source or its cited spot changes.
  const spotKey = `${ctx.source.id}:${cited}`;
  const [pick, setPick] = useState<{ key: string; tab: "view" | "text" }>();
  const tab = pick?.key === spotKey ? pick.tab : cited ? "text" : "view";

  if (!viewer) return <>{paper()}</>;
  const view = <viewer.View key={`${ctx.source.id}:${ctx.page ?? ""}:${ctx.startMs ?? ""}`} {...full} player={player} />;
  if (viewer.mode === "above-text")
    return (
      <>
        <div className={`vw-above vw-${viewer.id}`}>{view}</div>
        {paper(decorate)}
      </>
    );
  return (
    <>
      <div className="vw-switch">
        <Segmented
          label="Show"
          options={[
            { value: "view", label: viewer.label },
            { value: "text", label: "Text" },
          ]}
          value={tab}
          onChange={(t) => setPick({ key: spotKey, tab: t })}
        />
      </div>
      {tab === "view" ? <div className={`vw-view vw-${viewer.id}`}>{view}</div> : paper()}
    </>
  );
}
