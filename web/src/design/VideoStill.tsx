import { useEffect, useRef, useState } from "react";
import { drawFrame } from "./stillFrame";

/** Where a video with no moment of its own is shown: a second in, past a first frame that is often blank. */
const DEFAULT_AT_MS = 1_000;
/** Stills already drawn in this page, by video and moment, so a list shown again shows them at once. Oldest go first. */
const drawn = new Map<string, string>();
const KEEP_DRAWN = 200;

function keep(key: string, picture: string) {
  drawn.delete(key);
  drawn.set(key, picture);
  if (drawn.size > KEEP_DRAWN) drawn.delete(drawn.keys().next().value!);
}

/**
 * One frame of a video as a still picture: the video is loaded only once its box is near the screen, sought to
 * `atMs`, drawn on a canvas and let go, so a page of cards holds pictures, not players. A frame whose shape does not
 * suit its box (a tall video on a wide card) is shown whole on the colour of its own edges, larger only where plain page
 * around its drawing can be cut (stillFrame.ts). A
 * still drawn once is kept for the rest of the page's life, so a list shown again shows it at once. When
 * the frame cannot be drawn, the video itself stays, at that moment. Give it a `key` of its source and moment, so a
 * new one starts afresh.
 */
export function VideoStill({ src, atMs }: { src: string; atMs?: number }) {
  const box = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // Where the page cannot tell what is on screen, every still loads at once.
  const at = Math.max(0, atMs ?? DEFAULT_AT_MS) / 1000;
  const key = `${src}#t=${at}`;
  const [kept] = useState(() => drawn.get(key));
  const [near, setNear] = useState(() => !kept && typeof IntersectionObserver === "undefined");
  const [state, setState] = useState<"loading" | "drawn" | "video">(kept ? "drawn" : "loading");

  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "400px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [near]);

  // Only what is needed is fetched: the file's header, then the one moment it is sought to.
  function target(video: HTMLVideoElement) {
    const end = Number.isFinite(video.duration) && video.duration > 0 ? video.duration - 0.05 : at;
    return Math.min(at, end);
  }
  function seek(video: HTMLVideoElement) {
    const to = target(video);
    if (Math.abs(video.currentTime - to) < 0.05) {
      if (video.readyState >= 2) draw(video);
    } else video.currentTime = to;
  }
  function frameReady(video: HTMLVideoElement) {
    if (video.readyState >= 2 && Math.abs(video.currentTime - target(video)) < 0.05) draw(video);
  }

  function draw(video: HTMLVideoElement) {
    const c = canvas.current;
    const holder = box.current;
    if (state === "drawn" || !c || !holder) return;
    if (!video.videoWidth || !video.videoHeight) return setState("video");
    try {
      drawFrame(c, video, holder.clientWidth || 320, holder.clientHeight || 200);
      keep(key, c.toDataURL("image/jpeg", 0.85));
      setState("drawn");
    } catch {
      setState("video");
    }
  }

  if (kept)
    return (
      <span className="still drawn">
        <img src={kept} alt="" />
      </span>
    );
  return (
    <span ref={box} className={`still ${state}`}>
      <canvas ref={canvas} />
      {near && state !== "drawn" && (
        <video
          src={key}
          preload="metadata"
          muted
          playsInline
          tabIndex={-1}
          onLoadedMetadata={(e) => seek(e.currentTarget)}
          onLoadedData={(e) => frameReady(e.currentTarget)}
          onSeeked={(e) => frameReady(e.currentTarget)}
          onError={() => setState("video")}
        />
      )}
    </span>
  );
}
