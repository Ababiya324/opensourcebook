import { useImperativeHandle, useRef, useState } from "react";
import { youtubeEmbed } from "../../player/media";
import type { ViewerProps } from "./types";
import { youtubeId, youtubeStart } from "./youtube";

/**
 * A YouTube link's video in the privacy-enhanced player, above what was
 * read from it. It starts where a cite or the link says, and a time in the
 * transcript starts it there.
 */
export function YoutubeViewer({ source, startMs, player }: ViewerProps) {
  const id = youtubeId(source.url);
  const [at, setAt] = useState(() => ({ start: startMs !== undefined ? Math.floor(startMs / 1000) : youtubeStart(source.url), plays: 0 }));
  const box = useRef<HTMLDivElement>(null);
  useImperativeHandle(
    player,
    () => ({
      seek(seconds: number) {
        setAt((was) => ({ start: Math.floor(seconds), plays: was.plays + 1 }));
        box.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
      },
    }),
    [],
  );
  if (!id) return null;
  const query = new URLSearchParams({ rel: "0" });
  if (at.start) query.set("start", String(at.start));
  // A time picked in the transcript plays at once; opening the source does not.
  if (at.plays > 0) query.set("autoplay", "1");
  return (
    <div className="vw-youtube" ref={box}>
      <iframe
        key={at.plays}
        src={`${youtubeEmbed(id)}?${query}`}
        title={source.title}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}
