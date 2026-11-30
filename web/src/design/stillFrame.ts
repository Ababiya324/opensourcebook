/** Drawing one frame of a video as a still (VideoStill.tsx). */

/** How far a frame's shape may differ from its box before it is shown whole, on its own edge colours, not cropped. */
const CROP_TOLERANCE = 0.15;
/** How much larger than whole a frame of another shape is drawn, so its drawing reads on a small card; its far edges are trimmed. */
const WHOLE_ZOOM = 1.5;

/** Draws the video's current frame to fill a `w` by `h` box: cropped when its shape is near the box's, else nearly whole on its edge colours. */
export function drawFrame(c: HTMLCanvasElement, video: HTMLVideoElement, w: number, h: number) {
  const scale = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const fit = layoutFrame(vw, vh, c.width, c.height);
  if (fit.mode === "whole") {
    ctx.fillStyle = edgeColour(video, 0, vh);
    ctx.fillRect(0, 0, c.width / 2, c.height);
    ctx.fillStyle = edgeColour(video, vw - 2, vh);
    ctx.fillRect(c.width / 2, 0, c.width / 2, c.height);
  }
  ctx.drawImage(video, fit.x, fit.y, fit.w, fit.h);
  // Reading a pixel back throws when the frame is not this page's own, so a still that cannot be shown is found here.
  ctx.getImageData(0, 0, 1, 1);
}

/** Where a `vw` by `vh` frame goes in a `bw` by `bh` box: covering it when the shapes are near, else nearly whole and centred. */
export function layoutFrame(vw: number, vh: number, bw: number, bh: number): { mode: "cover" | "whole"; x: number; y: number; w: number; h: number } {
  const frame = vw / vh;
  const boxShape = bw / bh;
  const near = Math.abs(frame / boxShape - 1) <= CROP_TOLERANCE;
  const cover = Math.max(bw / vw, bh / vh);
  const k = near ? cover : Math.min(cover, Math.min(bw / vw, bh / vh) * WHOLE_ZOOM);
  const w = vw * k;
  const h = vh * k;
  return { mode: near ? "cover" : "whole", x: (bw - w) / 2, y: (bh - h) / 2, w, h };
}

/** The average colour of a two-pixel column of the frame from `x`, top to bottom, as a CSS colour. */
function edgeColour(video: HTMLVideoElement, x: number, vh: number): string {
  const probe = document.createElement("canvas");
  probe.width = 1;
  probe.height = 1;
  const p = probe.getContext("2d");
  if (!p) return "#0f172a";
  p.drawImage(video, Math.max(0, x), 0, 2, vh, 0, 0, 1, 1);
  const [r, g, b] = p.getImageData(0, 0, 1, 1).data;
  return `rgb(${r} ${g} ${b})`;
}
