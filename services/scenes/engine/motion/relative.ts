import type { Value } from "../core/types.ts";

export const RELATIVE: Record<string, string[]> = { dx: ["x"], dy: ["y"], dr: ["rotate"], dscale: ["scaleX", "scaleY"] };
/** Relative distances use the parent's axes, in the same units as the part's original pose. */
export function relativeProps(args: Record<string, Value>, now: (prop: string) => Value | undefined): Record<string, Value> {
  const out = { ...args };
  for (const [key, props] of Object.entries(RELATIVE)) {
    if (args[key] === undefined) continue;
    if (typeof args[key] !== "number" || !Number.isFinite(args[key])) throw new Error(`${key} must be a finite number`);
    for (const prop of props) {
      if (args[prop] !== undefined) throw new Error(`use either ${key} or ${prop}`);
      out[prop] = Number(now(prop) ?? (prop.startsWith("scale") ? 1 : 0)) + args[key];
    }
    delete out[key];
  }
  return out;
}
