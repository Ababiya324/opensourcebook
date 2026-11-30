import type { CSSProperties } from "react";
import type { Glimpse } from "../api/types";
import { mediaUrl } from "../player/media";
import { lookFor, type FormatLike } from "./formatLook";
import { FormatTile } from "./FormatTile";
import { Icon } from "./Icon";
import { VideoStill } from "./VideoStill";

/**
 * The face of a made thing in a list: a finished frame of its video or its picture when it has one, else the first
 * words it says on its format's colour with its format's mark drawn large behind them, else just that mark. What shows
 * is what the format put in its glimpse. `thumb` is the same face small, for a row in a list.
 */
export function GlimpseFace({
  type,
  glimpse,
  formats,
  thumb,
  showTile = true,
}: {
  type: string;
  glimpse?: Glimpse | undefined;
  formats: readonly FormatLike[];
  thumb?: boolean;
  showTile?: boolean;
}) {
  const look = lookFor(formats, type);
  const style = { "--fmt-bg": `var(--fmt-${look.colorSlot}-bg)`, "--fmt-fg": `var(--fmt-${look.colorSlot}-fg)` } as CSSProperties;
  const src = mediaUrl(glimpse?.media?.url);
  const picture = src && (glimpse?.media?.kind === "video" || glimpse?.media?.kind === "image");
  return (
    <span className={`face${thumb ? " thumb" : ""}${picture ? " pic" : " drawn"}`} style={style} aria-hidden="true">
      {src && glimpse?.media?.kind === "video" ? (
        <VideoStill key={`${src}@${glimpse.media.atMs ?? ""}`} src={src} {...(glimpse.media.atMs !== undefined ? { atMs: glimpse.media.atMs } : {})} />
      ) : src && glimpse?.media?.kind === "image" ? (
        <img src={src} alt="" loading="lazy" />
      ) : (
        <>
          <Icon name={look.icon} className="ico mark" />
          {glimpse?.text && <span className="said">{glimpse.text}</span>}
        </>
      )}
      {showTile && <FormatTile id={type} formats={formats} size="sm" solid />}
    </span>
  );
}
