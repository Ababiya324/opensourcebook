/** Drawing one frame of a video as a still (VideoStill.tsx). */

/** How far a frame's shape may differ from its box before it is shown whole when nothing is known of its drawing. */
const CROP_TOLERANCE = 0.15;
/** How much larger than the whole frame its drawing may be drawn, so a small drawing on a big page is not blown up past sharp. */
const MAX_ZOOM = 4;
/** How wide the frame is sampled to find where its drawing is, in pixels. */
const PROBE_WIDTH = 240;
/**
 * How far a sampled pixel's colour may stray from the background (summed over red, green and blue) and still be
 * background: at least this, and at least twice the frame's typical stray, so a page's grain or soft light is not
 * taken for drawing.
 */
const BACKGROUND_SLACK = 48;
/** The least share of a frame's drawing, along the side it is cut, that a zoomed still keeps; it zooms out until it does. */
const MIN_KEPT = 0.6;
/** Room kept around the drawing found, as a share of the frame's short side, so nothing drawn touches the card's edge. */
const MARGIN = 0.04;
/**
 * The least run of empty page, as a share of the side, that a cut may fall in: wider than the space between the lines
 * of one title or paragraph, so a block of text is kept or left out as a whole.
 */
const MIN_GAP = 0.03;
/** How many sizes between filling the card and showing the whole drawing are tried, to find one that cuts no line. */
const ZOOM_STEPS = 16;

/** Which sampled rows and columns of a frame hold drawing (anything off its background colour). */
export interface Drawing {
  rows: readonly boolean[];
  cols: readonly boolean[];
}

/** Where the frame is drawn in the box: its top-left corner and size, in the box's pixels. */
export interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Draws the video's current frame to fill a `w` by `h` box, placed as `layoutFrame` says, any room left on the colour
 * of the frame's own edges.
 */
export function drawFrame(c: HTMLCanvasElement, video: HTMLVideoElement, w: number, h: number) {
  const scale = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const fit = layoutFrame(vw, vh, c.width, c.height, drawingOf(video));
  if (fit.x > 0.5 || fit.x + fit.w < c.width - 0.5) {
    ctx.fillStyle = css(edgeColour(video, 0, 0, 2, vh));
    ctx.fillRect(0, 0, c.width / 2, c.height);
    ctx.fillStyle = css(edgeColour(video, vw - 2, 0, 2, vh));
    ctx.fillRect(c.width / 2, 0, c.width / 2, c.height);
  }
  if (fit.y > 0.5 || fit.y + fit.h < c.height - 0.5) {
    ctx.fillStyle = css(edgeColour(video, 0, 0, vw, 2));
    ctx.fillRect(0, 0, c.width, c.height / 2);
    ctx.fillStyle = css(edgeColour(video, 0, vh - 2, vw, 2));
    ctx.fillRect(0, c.height / 2, c.width, c.height / 2);
  }
  ctx.drawImage(video, fit.x, fit.y, fit.w, fit.h);
  // Reading a pixel back throws when the frame is not this page's own, so a still that cannot be shown is found here.
  ctx.getImageData(0, 0, 1, 1);
}

/**
 * Where a `vw` by `vh` frame goes in a `bw` by `bh` box. With `drawing` known, the part of the frame that holds it
 * (and a little margin) is zoomed to fill the box, so a tall video on a wide card, or a small drawing on a dark page,
 * reads at a glance. Where filling would cut the drawing, the cut falls only on an empty row or column, so a line of
 * text is kept whole or left out whole, and most of the drawing (MIN_KEPT) stays; when no such cut exists the zoom
 * eases off, down to the whole drawing shown
 * on its page. A drawing that runs off both ends of the frame (a photograph) is cropped like any picture. Without
 * `drawing`, a frame near the box's shape covers it and any other is shown whole.
 */
export function layoutFrame(vw: number, vh: number, bw: number, bh: number, drawing?: Drawing): Placed {
  const whole = Math.min(bw / vw, bh / vh);
  const cover = Math.max(bw / vw, bh / vh);
  const across = drawing && span(drawing.cols);
  const down = drawing && span(drawing.rows);
  if (!drawing || !across || !down) {
    const k = Math.abs(vw / vh / (bw / bh) - 1) <= CROP_TOLERANCE ? cover : whole;
    return { x: (bw - vw * k) / 2, y: (bh - vh * k) / 2, w: vw * k, h: vh * k };
  }
  const margin = MARGIN * Math.min(vw, vh);
  const x0 = Math.max(0, across[0] * vw - margin);
  const x1 = Math.min(vw, across[1] * vw + margin);
  const y0 = Math.max(0, down[0] * vh - margin);
  const y1 = Math.min(vh, down[1] * vh + margin);
  const most = whole * MAX_ZOOM;
  const fill = Math.min(most, Math.max(bw / (x1 - x0), bh / (y1 - y0)));
  const fit = Math.min(fill, bw / (x1 - x0), bh / (y1 - y0));
  for (let step = 0; step <= ZOOM_STEPS; step++) {
    const k = fill * Math.pow(fit / fill, step / ZOOM_STEPS);
    const sx = windowStart(drawing.cols, vw, bw / k, x0, x1);
    const sy = windowStart(drawing.rows, vh, bh / k, y0, y1);
    if (sx !== undefined && sy !== undefined) return { x: -sx * k, y: -sy * k, w: vw * k, h: vh * k };
  }
  const k = fit;
  return { x: -((x0 + x1) / 2 - bw / k / 2) * k, y: -((y0 + y1) / 2 - bh / k / 2) * k, w: vw * k, h: vh * k };
}

/** The first and last share of a side that hold drawing, or undefined when none does. */
function span(busy: readonly boolean[]): [number, number] | undefined {
  const first = busy.indexOf(true);
  if (first < 0) return undefined;
  return [first / busy.length, (busy.lastIndexOf(true) + 1) / busy.length];
}

/**
 * Where along one side of `size` frame pixels a window of `len` starts, given the drawing with its margin runs from
 * `from` to `to` and `busy` says which samples hold drawing. A window that holds it all is centred on it, kept on the
 * frame where it can be. A shorter one must begin and end in a wide run of empty samples (MIN_GAP) or at the frame's
 * own ends; of those, the one holding the most drawing, the earliest on a tie, so a title at the top stays. Undefined
 * when none does or the best keeps too little of the drawing, unless the drawing runs off both ends, which is cut
 * anywhere, centred.
 */
function windowStart(busy: readonly boolean[], size: number, len: number, from: number, to: number): number | undefined {
  if (len >= to - from - 0.5) {
    const start = (from + to) / 2 - len / 2;
    return Math.min(Math.max(start, Math.min(0, size - len)), Math.max(0, size - len));
  }
  const n = busy.length;
  if (busy[0] && busy[n - 1]) return (size - len) / 2;
  const at = (px: number) => Math.min(n - 1, Math.max(0, Math.floor((px / size) * n)));
  // How long the run of empty samples each sample sits in is.
  const run = new Array<number>(n).fill(0);
  for (let i = 0; i < n; ) {
    let j = i;
    while (j < n && !busy[j]) j++;
    for (let t = i; t < j; t++) run[t] = j - i;
    i = Math.max(j, i + 1);
  }
  const gap = Math.max(1, Math.round(MIN_GAP * n));
  const clear = (px: number) => px <= 0.5 || px >= size - 0.5 || run[at(px)]! >= gap;
  // The first stretch of starts that hold the most drawing; its middle, so both cuts sit well inside their gaps.
  let first: number | undefined;
  let last: number | undefined;
  let bestHeld = -1;
  const stepPx = size / n;
  for (let start = 0; start + len <= size + 0.5; start += stepPx) {
    const end = Math.min(size, start + len);
    if (!clear(start) || !clear(end)) continue;
    let held = 0;
    for (let i = at(start); i <= at(end - 0.5); i++) if (busy[i]) held++;
    if (held > bestHeld) {
      bestHeld = held;
      first = last = start;
    } else if (held === bestHeld && last !== undefined && start - last < stepPx * 1.5) last = start;
  }
  const best = first !== undefined && last !== undefined ? (first + last) / 2 : undefined;
  const total = busy.filter(Boolean).length;
  return best !== undefined && bestHeld >= total * MIN_KEPT ? best : undefined;
}

/**
 * Which rows and columns of a `w` by `h` grid of RGBA pixels hold drawing: any pixel well off the background colour,
 * taken as the colour most of its four corners share.
 */
export function findDrawing(pixels: ArrayLike<number>, w: number, h: number): Drawing {
  const px = (x: number, y: number): [number, number, number] => {
    const i = (y * w + x) * 4;
    return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
  };
  const off = (a: readonly number[], b: readonly number[]) => Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) + Math.abs(a[2]! - b[2]!);
  const corners = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)];
  const near = (a: readonly number[]) => corners.filter((c) => off(c, a) <= BACKGROUND_SLACK).length;
  const bg = corners.reduce((a, b) => (near(b) > near(a) ? b : a));
  const strays = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) strays[y * w + x] = off(px(x, y), bg);
  const typical = Float32Array.from(strays).sort()[Math.floor(strays.length / 2)] ?? 0;
  const slack = Math.max(BACKGROUND_SLACK, typical * 2);
  const rows = new Array<boolean>(h).fill(false);
  const cols = new Array<boolean>(w).fill(false);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (strays[y * w + x]! > slack) {
        rows[y] = true;
        cols[x] = true;
      }
  return { rows, cols };
}

/** Which rows and columns of the video's current frame hold drawing, found on a small copy of it. */
function drawingOf(video: HTMLVideoElement): Drawing | undefined {
  const pw = PROBE_WIDTH;
  const ph = Math.max(1, Math.round((PROBE_WIDTH * video.videoHeight) / video.videoWidth));
  const probe = document.createElement("canvas");
  probe.width = pw;
  probe.height = ph;
  const p = probe.getContext("2d", { willReadFrequently: true });
  if (!p) return undefined;
  p.drawImage(video, 0, 0, pw, ph);
  return findDrawing(p.getImageData(0, 0, pw, ph).data, pw, ph);
}

/** The average colour of a strip of the frame (`sw` by `sh` from `sx`, `sy`): the colour of that edge. */
function edgeColour(video: HTMLVideoElement, sx: number, sy: number, sw: number, sh: number): [number, number, number] {
  const probe = document.createElement("canvas");
  probe.width = 1;
  probe.height = 1;
  const p = probe.getContext("2d");
  if (!p) return [15, 23, 42];
  p.drawImage(video, Math.max(0, sx), Math.max(0, sy), sw, sh, 0, 0, 1, 1);
  const [r, g, b] = p.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!];
}

function css([r, g, b]: readonly [number, number, number]): string {
  return `rgb(${r} ${g} ${b})`;
}
