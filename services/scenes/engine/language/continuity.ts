// Scene boundaries retain resolved values, rather than replaying the old scene's commands.
import { EASES } from "../core/ease.ts";
import { evaluate, sample } from "../core/evaluate.ts";
import { featureEnabled, type FeatureFlags } from "../core/features.ts";
import type { Props, Resolved, Scene, SceneDoc, SceneNode, Track } from "../core/types.ts";
import { decompose, IDENTITY, invert, local, mul, type Mat } from "../motion/matrix.ts";
import { anchorShape, TRANSITION_FIELDS, type ClipTransition, type TransitionDirection, type TransitionMode as ClipMode } from "../motion/transitions.ts";
import type { BoardSceneMeta, BoardState } from "./one-board.ts";

export type TransitionMode = "cut" | "carry" | "continuous";
export type { TransitionDirection };
/** The ways the scene language itself joins a scene to the one before. Every one produces a `ClipTransition`. */
export type Transition = { mode: TransitionMode; frames?: number; direction?: TransitionDirection };
/** The group that holds the previous scene's departing things while they leave. */
export const CONTINUOUS_EXIT = "__continuous_exit";
const EXIT_PREFIX = "__prev.";
export type HandoffElement = { id: string; kind: Resolved["kind"]; parent?: string; props: Props; matrix: Mat; opacity: number };
export type Handoff = { transitionHistory?: ClipMode[]; narration?: import("../motion/transition-planner.ts").BoundaryNarration; width: number; height: number; background: string; elements: HandoffElement[]; board?: BoardState };
/** A built scene with how it comes in (a carry or a continuous canvas made here, or a change drawn across the cut), and
 * in a one-board world what it found on the board and leaves on it. */
export type ContinuousScene = Scene & { transition?: ClipTransition; board?: BoardSceneMeta };
export function handoff(scene: Scene, frame = scene.frames - 1): Handoff {
  const elements: HandoffElement[] = [];
  const visit = (nodes: Resolved[], parent: string | undefined, world: Mat, opacity = 1) => {
    for (const node of nodes) {
      const p = node.props;
      const n = (key: string, fallback = 0) => typeof p[key] === "number" ? p[key] as number : fallback;
      const matrix = mul(world, local({ x: n("x"), y: n("y"), rotate: n("rotate"), skew: n("skew"), scaleX: n("scaleX", 1), scaleY: n("scaleY", 1) }));
      const shown = opacity * n("opacity", 1);
      elements.push({ id: node.id, kind: node.kind, parent, props: structuredClone(p), matrix, opacity: shown });
      visit(node.children, node.id, matrix, shown);
    }
  };
  visit(evaluate(scene, frame), undefined, IDENTITY);
  const board = (scene as ContinuousScene).board?.state;
  if (board) return { width: scene.width, height: scene.height, background: scene.background, elements, board };
  return { width: scene.width, height: scene.height, background: scene.background, elements };
}

/**
 * Blend matching ids into the new scene's own motion, retaining every key after the entry. A `continuous` transition
 * also treats the two scenes as one canvas: what the old scene had and the new one does not travels off one edge while
 * what is new travels on from the opposite edge (`direction` is the way the canvas travels; `left` by default, `diag`
 * down and to the right).
 */
export function carry(scene: Scene, previous: Handoff | undefined, transition: Transition = { mode: "carry" }, features?: Partial<FeatureFlags>): ContinuousScene {
  if (transition.mode === "cut" || !featureEnabled("continuity", features)) return scene;
  const clip: ClipTransition = {
    mode: transition.mode,
    ...(transition.frames !== undefined ? { frames: transition.frames } : {}),
    ...(transition.mode === "continuous" && transition.direction ? { direction: transition.direction } : {}),
  };
  if (!previous) return { ...scene, transition: clip };
  if (previous.width !== scene.width || previous.height !== scene.height) throw new Error("carry needs scenes with the same frame size");
  if (transition.frames !== undefined && (!Number.isFinite(transition.frames) || transition.frames <= 0)) throw new Error("carry frames must be a positive finite number");
  const end = Math.max(1, Math.min(scene.frames - 1, Math.round(transition.frames ?? scene.fps * 0.6)));
  const old = new Map(previous.elements.map((e) => [e.id, e]));
  const initial = handoff(scene, 0);
  const next = new Map(initial.elements.map((e) => [e.id, e]));
  const goals = new Map(handoff(scene, end).elements.map((e) => [e.id, e]));
  const tracks: Track[] = [];
  const replaced = new Set<string>();
  const mechanisms = initial.elements.filter(e => e.props.mechanism === 1 && old.get(e.id)?.props.mechanism === 1).map(e => e.id);
  for (const node of initial.elements) {
    if (mechanisms.some(id => node.id.startsWith(`${id}.`))) continue;
    const before = old.get(node.id);
    if (!before || before.kind !== node.kind) continue;
    const parent = node.parent ? old.get(node.parent) ?? next.get(node.parent) : undefined;
    const pose = decompose(parent ? mul(invert(parent.matrix), before.matrix) : before.matrix);
    const from = { ...before.props, ...pose, opacity: before.opacity / (parent?.opacity || 1) };
    const goal = goals.get(node.id)!.props;
    for (const [prop, value] of Object.entries(from)) {
      if (mechanisms.includes(node.id) && prop.startsWith("state")) continue;
      if (goal[prop] === undefined) continue;
      const existing = scene.tracks.find((t) => t.target === node.id && t.prop === prop);
      replaced.add(node.id + "\0" + prop);
      tracks.push({ target: node.id, prop, keys: [{ at: 0, value }, { at: end, value: goal[prop]!, ease: "smooth" }, ...(existing?.keys.filter((k) => k.at > end) ?? [])] });
    }
  }
  const nodes = [...scene.nodes];
  if (transition.mode === "continuous") {
    const moves = ({ left: [["x", -1]], right: [["x", 1]], up: [["y", -1]], down: [["y", 1]], diag: [["x", 1], ["y", 1]] } as const)[transition.direction ?? "left"];
    const spanOf = (axis: "x" | "y") => (axis === "x" ? scene.width : scene.height);
    const slide = (target: string, prop: string, from: number, to: number) => tracks.push({ target, prop, keys: [{ at: 0, value: from }, { at: end, value: to, ease: "smooth" }] });
    // What the new scene brings that the old one did not have comes in from the far edge.
    const arriving = new Set(scene.nodes.filter((n) => !n.parent && n.id !== "camera" && !n.props.screen && old.get(n.id)?.kind !== n.kind).map((n) => n.id));
    // Tracks in a built scene are final, so the slide is added to the node's own motion here, a key a frame.
    for (const id of arriving) {
      for (const [axis, sign] of moves) {
        const own = scene.tracks.find((t) => t.target === id && t.prop === axis);
        const rest = scene.nodes.find((n) => n.id === id)?.props[axis];
        const base = (f: number) => { const v = own ? sample(own.keys, f) : rest; return typeof v === "number" ? v : 0; };
        replaced.add(id + "\0" + axis);
        tracks.push({ target: id, prop: axis, keys: [...Array.from({ length: end + 1 }, (_, f) => ({ at: f, value: base(f) - sign * spanOf(axis) * (1 - EASES.smooth(f / end)), ease: "linear" as const })), ...(own?.keys.filter((k) => k.at > end) ?? [])] });
      }
    }
    // What the old scene had that the new one does not leaves from the near edge, as a copy of what was on screen.
    const members = new Map<string, string>();
    for (const e of previous.elements) if (!e.parent) members.set(e.id, e.id); else if (members.has(e.parent)) members.set(e.id, members.get(e.parent)!);
    const kept = new Set<string>();
    for (const [id, top] of members) if (next.get(id)?.kind === old.get(id)?.kind && next.has(id)) kept.add(top);
    const leaving = previous.elements.filter((e) => !e.parent && e.id !== "camera" && !e.props.screen && e.opacity > 0.05 && !kept.has(e.id)).map((e) => e.id);
    if (leaving.length) {
      const gone = new Set(leaving);
      const copy: SceneNode[] = [{ id: CONTINUOUS_EXIT, kind: "group", props: { x: 0, y: 0, opacity: 1 } }];
      for (const e of previous.elements) {
        const top = members.get(e.id)!;
        if (!gone.has(top)) continue;
        copy.push({ id: EXIT_PREFIX + e.id, kind: e.kind, parent: e.parent ? EXIT_PREFIX + e.parent : CONTINUOUS_EXIT, props: structuredClone(e.props) });
      }
      nodes.unshift(...copy);
      for (const [axis, sign] of moves) slide(CONTINUOUS_EXIT, axis, 0, sign * spanOf(axis));
      slide(CONTINUOUS_EXIT, "opacity", 1, 0);
    }
  }
  return { ...scene, nodes, transition: { ...clip, frames: end }, tracks: [...scene.tracks.filter((t) => !replaced.has(t.target + "\0" + t.prop)), ...tracks] };
}

/** A way between beats as a style's world declares it (engine/style/world.ts). */
export type WorldJoin = { mode: ClipMode; frames?: number; direction?: TransitionDirection; neverCut?: boolean };

/**
 * The transition a style's world puts between a scene and the one before, or undefined for a plain cut. `carry` and
 * `continuous` are made here by `carry` (`seamless`); every other mode is drawn across the cut by the video and comes
 * back as itself (`drawn`), with its direction and length. A match-cut or a morph turns on a part both scenes have, the
 * first one the new scene shows that the old one showed too; with none in common the two scenes are carried instead,
 * so a world that never cuts still does not.
 */
export function worldJoin(world: WorldJoin, o: { previous: Handoff; scene: Scene; carryFrames: number }): { seamless?: Transition; drawn?: ClipTransition } | undefined {
  const takes = (field: keyof ClipTransition) => (TRANSITION_FIELDS[world.mode] as readonly string[]).includes(field);
  const seamless = (mode: "carry" | "continuous"): { seamless: Transition } => ({ seamless: { mode, frames: world.frames ?? o.carryFrames, ...(mode === "continuous" && world.direction ? { direction: world.direction } : {}) } });
  if (world.mode === "continuous") return seamless("continuous");
  if (world.mode === "carry") return seamless("carry");
  if (world.mode === "cut") return world.neverCut ? seamless("carry") : undefined;
  const drawn: ClipTransition = { mode: world.mode, ...(world.frames !== undefined ? { frames: world.frames } : {}), ...(world.direction && takes("direction") ? { direction: world.direction } : {}) };
  if (world.mode === "match-cut" || world.mode === "morph") {
    const before = new Map(o.previous.elements.map((e) => [e.id, e]));
    const shaped = (e: HandoffElement): boolean => (e.kind === "path" ? Array.isArray(e.props.points) && e.props.points.length >= 4 : e.kind === "image" ? Number(e.props.w) > 0 && Number(e.props.h) > 0 : e.kind === "text" ? !!String(e.props.text ?? "") : o.previous.elements.some((c) => c.parent === e.id && shaped(c)));
    const anchor = o.scene.nodes.find((n) => {
      const e = before.get(n.id);
      return !n.parent && n.id !== "camera" && !n.props.screen && e?.kind === n.kind && e.opacity > 0.05 && shaped(e) && anchorShape(o.scene, n.id, 0);
    })?.id;
    if (!anchor) return seamless("carry");
    drawn.anchor = anchor;
  }
  return { drawn };
}

/** Restore local mechanism poses before scene moves compile, so relative moves start where the last beat ended. */
export function restorePrograms(doc: SceneDoc, previous: Handoff): Set<string> {
  const old = new Map(previous.elements.map(e => [e.id, e]));
  const roots = new Set(previous.elements.filter(e => e.props.mechanism === 1).map(e => e.id));
  const restored = new Set<string>();
  for (const step of doc.steps) for (const node of step.add ?? []) {
    const before = old.get(node.id);
    if (!before || ![...roots].some(id => node.id === id || node.id.startsWith(`${id}.`))) continue;
    if (roots.has(node.id)) {
      // Layout owns the program's box; the mechanism owns its state and every local part pose.
      node.props = { ...node.props, ...Object.fromEntries(Object.entries(before.props).filter(([k]) => k.startsWith("state"))) };
    } else {
      node.props = { ...node.props, ...before.props };
      restored.add(node.id);
    }
  }
  return restored;
}
