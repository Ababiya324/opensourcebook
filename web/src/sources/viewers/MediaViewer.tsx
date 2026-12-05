import { useImperativeHandle, useRef, type SyntheticEvent } from "react";
import type { ViewerProps } from "./types";
import { t } from "../../strings";

/**
 * An uploaded recording's own player above its transcript: sound or
 * video, by the file's type. It starts where a cite says, and a time in the
 * transcript moves it there.
 */
export function MediaViewer({ source, fileUrl, fileType, startMs, player, onTime }: ViewerProps) {
  const media = useRef<HTMLMediaElement | null>(null);
  useImperativeHandle(
    player,
    () => ({
      seek(seconds: number) {
        const el = media.current;
        if (!el) return;
        el.currentTime = seconds;
        el.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
        try {
          void el.play()?.catch(() => undefined);
        } catch {
          // A browser that will not play without a click of its own keeps the new place, paused.
        }
      },
    }),
    [],
  );
  if (!fileUrl) return null;
  // A media fragment starts the player at the cited moment.
  const src = startMs ? `${fileUrl}#t=${Math.floor(startMs / 1000)}` : fileUrl;
  const keep = (el: HTMLMediaElement | null) => {
    media.current = el;
  };
  const time = (e: SyntheticEvent<HTMLMediaElement>) => onTime?.(e.currentTarget.currentTime);
  return fileType?.startsWith("audio/") ? (
    <div className="vw-media audio">
      <audio ref={keep} onTimeUpdate={time} controls preload="metadata" src={src} aria-label={t("sourceViewer.sound", { title: source.title })} />
    </div>
  ) : (
    <div className="vw-media video">
      <video ref={keep} onTimeUpdate={time} controls preload="metadata" playsInline src={src} aria-label={t("sourceViewer.video", { title: source.title })} />
    </div>
  );
}
