import type { Glimpse } from "../api/types";
import { SLOT_COUNT } from "../design/formatLook";

/** How many of a project's newest outputs Home looks through for its picture. */
export const FACE_LOOKS_AT = 12;

/**
 * The made thing whose face stands for a project: the newest with a moving picture, else the newest with a still one,
 * else simply the newest. `made` is newest first, as the engine lists it.
 */
export function bestMade<T extends { glimpse?: Glimpse | undefined }>(made: readonly T[]): T | undefined {
  return made.find((o) => o.glimpse?.media?.kind === "video") ?? made.find((o) => o.glimpse?.media?.kind === "image") ?? made[0];
}

/** The least a source's picture must measure to stand for its project on a card: big enough to stay sharp, near a card's shape. */
const GOOD_PICTURE = { shortSide: 300, longSide: 480, widest: 2.4, tallest: 0.6 };

/** Whether a picture of this size is good enough to stand for its project: not an icon, a logo strip or a thin chart. */
export function goodPicture(width: number, height: number): boolean {
  if (!(width > 0 && height > 0)) return false;
  const shape = width / height;
  return (
    Math.min(width, height) >= GOOD_PICTURE.shortSide &&
    Math.max(width, height) >= GOOD_PICTURE.longSide &&
    shape <= GOOD_PICTURE.widest &&
    shape >= GOOD_PICTURE.tallest
  );
}

/** A colour slot for a project with nothing made yet, the same each time for the same project; never the neutral one. */
export function projectSlot(seed: string): number {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return (h % (SLOT_COUNT - 1)) + 1;
}
