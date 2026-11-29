import assert from "node:assert/strict";
import test from "node:test";
import { area, bounds, ISO_PITCH, isoAxes, isoBoxFaces, isoExtrude, isoProject, isoSolid, parseSvgPath, svgPathBounds, svgPathPoints, svgPathSubpaths, type IsoFace, type IsoSolid, type Pt, type SvgSegment, type Vec3 } from "./geometry.ts";
import { apply } from "./matrix.ts";
import { seeded } from "./random.ts";

const close = (a: number, b: number, eps = 1e-9, why = "") => assert.ok(Math.abs(a - b) <= eps, `${why} ${a} vs ${b}`);
const closePt = (a: Pt, b: Pt, eps = 1e-9, why = "") => {
  close(a[0], b[0], eps, `${why} x`);
  close(a[1], b[1], eps, `${why} y`);
};
const box = (d: string) => {
  const b = svgPathBounds(d);
  assert.ok(b, `no bounds for ${d}`);
  return [b.x0, b.y0, b.x1, b.y1];
};
const closeBox = (got: number[], want: number[], eps = 1e-9) => got.forEach((v, i) => close(v, want[i]!, eps, `bound ${i}`));

// The true curve, sampled very finely, straight from the segment definitions.
function dense(seg: SvgSegment, n = 20000): Pt[] {
  const out: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const u = 1 - t;
    if (seg.kind === "cubic") out.push([u ** 3 * seg.from[0] + 3 * u * u * t * seg.c1[0] + 3 * u * t * t * seg.c2[0] + t ** 3 * seg.to[0], u ** 3 * seg.from[1] + 3 * u * u * t * seg.c1[1] + 3 * u * t * t * seg.c2[1] + t ** 3 * seg.to[1]]);
    else if (seg.kind === "quad") out.push([u * u * seg.from[0] + 2 * u * t * seg.c[0] + t * t * seg.to[0], u * u * seg.from[1] + 2 * u * t * seg.c[1] + t * t * seg.to[1]]);
    else if (seg.kind === "arc") {
      const th = seg.start + seg.sweep * t;
      out.push([seg.cx + seg.rx * Math.cos(seg.phi) * Math.cos(th) - seg.ry * Math.sin(seg.phi) * Math.sin(th), seg.cy + seg.rx * Math.sin(seg.phi) * Math.cos(th) + seg.ry * Math.cos(seg.phi) * Math.sin(th)]);
    } else if (seg.kind === "line") out.push([seg.from[0] + (seg.to[0] - seg.from[0]) * t, seg.from[1] + (seg.to[1] - seg.from[1]) * t]);
    else out.push(seg.to);
  }
  return out;
}
const denseBox = (d: string) => {
  const b = bounds(parseSvgPath(d)!.flatMap((s) => dense(s)));
  return [b.x0, b.y0, b.x1, b.y1];
};
const toLine = (p: Pt, a: Pt, b: Pt) => {
  const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
  const l2 = ex * ex + ey * ey;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t);
};

test("lines, moves and closes read every absolute and relative form", () => {
  const segs = parseSvgPath("M10 20 L30 20 l0 10 H5 h5 V0 v-5 Z m5 5 l1 1 z")!;
  assert.deepEqual(segs.map((s) => s.kind), ["move", "line", "line", "line", "line", "line", "line", "line", "move", "line", "line"]);
  assert.deepEqual(segs.filter((s) => s.kind === "line").map((s) => s.kind === "line" && s.to), [[30, 20], [30, 30], [5, 30], [10, 30], [10, 0], [10, -5], [10, 20], [16, 26], [15, 25]]);
  // After a close, a relative move starts from the subpath's start, not from the last point drawn.
  assert.deepEqual(segs[8], { kind: "move", to: [15, 25] });
  closeBox(box("M10 20 L30 20 l0 10 H5 h5 V0 v-5 Z"), [5, -5, 30, 30]);
});

test("pairs after a moveto are lines, absolute after M and relative after m", () => {
  assert.deepEqual(parseSvgPath("M0 0 10 0 10 10"), parseSvgPath("M0 0 L10 0 L10 10"));
  assert.deepEqual(parseSvgPath("m5 5 10 0 0 10"), parseSvgPath("M5 5 l10 0 l0 10"));
  // The first pair of a relative moveto at the start of the data is absolute.
  assert.deepEqual(parseSvgPath("m5 5")![0], { kind: "move", to: [5, 5] });
  // Repeated groups carry on with the same command.
  assert.deepEqual(parseSvgPath("M0 0 h10 20 v5 5"), parseSvgPath("M0 0 h10 h20 v5 v5"));
  assert.deepEqual(parseSvgPath("M0 0 C1 1 2 2 3 3 4 4 5 5 6 6"), parseSvgPath("M0 0 C1 1 2 2 3 3 C4 4 5 5 6 6"));
});

test("numbers pack against each other the way the grammar allows", () => {
  // A sign or a second decimal point starts a new number; exponents belong to the number before them.
  assert.deepEqual(parseSvgPath("M10-20.5.5.5L1e2,2E-1"), [
    { kind: "move", to: [10, -20.5] },
    { kind: "line", from: [10, -20.5], to: [0.5, 0.5] },
    { kind: "line", from: [0.5, 0.5], to: [100, 0.2] },
  ]);
  assert.deepEqual(parseSvgPath("M.5.5l-.5-.5"), [{ kind: "move", to: [0.5, 0.5] }, { kind: "line", from: [0.5, 0.5], to: [0, 0] }]);
  assert.deepEqual(parseSvgPath("M+1,+2\n\tL\r3 4"), [{ kind: "move", to: [1, 2] }, { kind: "line", from: [1, 2], to: [3, 4] }]);
  // A lone number left over is not a pair.
  assert.equal(parseSvgPath("M10-20.5.5L1e2,2E-1"), undefined);
});

test("a cubic's bounds come from its turning points, not its control points", () => {
  closeBox(box("M0 0 C 0 -100 100 -100 100 0"), [0, -75, 100, 0]);
  for (const d of ["M10 80 C 40 10, 65 10, 95 80", "M0 0 C 200 0 -100 100 100 100", "M50 50 c-80 -90 120 -140 30 60", "M0 0 C 30 0 70 0 100 0", "M3 7 C 3 7 3 7 9 1"]) closeBox(box(d), denseBox(d), 1e-6);
  // Tight: the control points stray far outside, the curve does not.
  const [, y0] = box("M0 0 C 0 -300 100 -300 100 0");
  close(y0, -225);
});

test("S reflects the previous cubic's second control point, or uses the current point after anything else", () => {
  const segs = parseSvgPath("M0 0 C 10 -20 30 -20 40 0 S 70 20 80 0 s 20 20 40 0")!;
  const [s1, s2] = [segs[2] as Extract<SvgSegment, { kind: "cubic" }>, segs[3] as Extract<SvgSegment, { kind: "cubic" }>];
  assert.deepEqual(s1.c1, [50, 20]);
  assert.deepEqual(s2.c1, [90, -20]);
  assert.deepEqual(s2.c2, [100, 20]);
  const after = parseSvgPath("M0 0 L 10 10 S 20 20 30 10")![2] as Extract<SvgSegment, { kind: "cubic" }>;
  assert.deepEqual(after.c1, [10, 10]);
  const afterQuad = parseSvgPath("M0 0 Q 5 5 10 0 S 20 20 30 10")![2] as Extract<SvgSegment, { kind: "cubic" }>;
  assert.deepEqual(afterQuad.c1, [10, 0]);
});

test("quadratics and T reflect, and their bounds are exact", () => {
  const segs = parseSvgPath("M0 0 Q 50 100 100 0 T 200 0 t 100 0")!;
  assert.deepEqual((segs[2] as Extract<SvgSegment, { kind: "quad" }>).c, [150, -100]);
  assert.deepEqual((segs[3] as Extract<SvgSegment, { kind: "quad" }>).c, [250, 100]);
  closeBox(box("M0 0 Q 50 100 100 0 T 200 0"), [0, -50, 200, 50]);
  for (const d of ["M10 10 q 90 -60 40 80", "M0 0 Q -50 50 0 100 T 0 200", "M0 0 Q 0 0 10 10"]) closeBox(box(d), denseBox(d), 1e-6);
  // A T with no quadratic before it is a straight line drawn as a curve.
  const plain = parseSvgPath("M0 0 L10 0 T 20 10")![2] as Extract<SvgSegment, { kind: "quad" }>;
  assert.deepEqual(plain.c, [10, 0]);
});

test("arcs follow the implementation notes: center form, flags, radii grown to fit", () => {
  // A half circle of radius 50 over a chord of 100, both ways round.
  closeBox(box("M0 0 A 50 50 0 0 1 100 0"), [0, -50, 100, 0]);
  closeBox(box("M0 0 A 50 50 0 0 0 100 0"), [0, 0, 100, 50]);
  // Radii too small for the chord are scaled up until the ellipse reaches.
  closeBox(box("M0 0 A 1 1 0 0 1 100 0"), [0, -50, 100, 0]);
  // Large-arc and sweep pick one of four arcs.
  const big = box("M0 0 A 60 60 0 1 1 100 0");
  closeBox(big, denseBox("M0 0 A 60 60 0 1 1 100 0"), 1e-6);
  // Clockwise from the left end with its center above the chord, so it climbs past the center's own height.
  close(big[1]!, -(60 + Math.sqrt(60 * 60 - 50 * 50)), 1e-9);
  closeBox(box("M0 0 A 60 60 0 0 1 100 0").slice(1, 2), [-(60 - Math.sqrt(1100))]);
  // Rotated ellipses, all four flag pairs, relative too.
  for (const d of ["M10 10 A 80 30 30 0 1 120 60", "M10 10 A 80 30 30 1 0 120 60", "M10 10 a 80 30 -60 1 1 110 50", "M0 0 A 40 20 90 0 0 30 30", "M0 0 a 25 100 -30 0 1 50 -25"]) closeBox(box(d), denseBox(d), 1e-6);
  const arc = parseSvgPath("M0 0 A 50 50 0 0 1 100 0")![1] as Extract<SvgSegment, { kind: "arc" }>;
  closePt([arc.cx, arc.cy], [50, 0]);
  close(Math.abs(arc.sweep), Math.PI);
});

test("arc flags may be packed against each other and the next number", () => {
  const spaced = parseSvgPath("M0 0 a 5 5 0 1 1 10 0");
  for (const d of ["M0 0a5 5 0 1110 0", "M0 0a5,5,0,1,1,10,0", "M0 0a5 5 0 1,1 10 0", "M0 0a5 5 0 11 10 0", "M0 0a5 5 0 1 110 0"]) assert.deepEqual(parseSvgPath(d), spaced, d);
  // "0 0110 20" is the flags 0 and 1, then 10 and 20.
  assert.deepEqual(parseSvgPath("M0 0 A 5 5 0 0110 20"), parseSvgPath("M0 0 A 5 5 0 0 1 10 20"));
  assert.equal(parseSvgPath("M0 0 a5 5 0 2 1 10 0"), undefined, "a flag is 0 or 1");
  assert.equal(parseSvgPath("M0 0 a5 5 0 1.0 1 10 0"), undefined, "a flag is one digit");
});

test("degenerate arcs: a zero radius is a line and a zero-length arc draws nothing", () => {
  assert.deepEqual(parseSvgPath("M0 0 A 0 10 0 0 1 10 10")![1], { kind: "line", from: [0, 0], to: [10, 10] });
  assert.equal(parseSvgPath("M5 5 A 10 10 0 0 1 5 5")!.length, 1);
  // Negative radii count by their size.
  assert.deepEqual(box("M0 0 A -50 -50 0 0 1 100 0"), box("M0 0 A 50 50 0 0 1 100 0"));
});

test("malformed or unknown data gives nothing rather than part of a shape", () => {
  for (const d of ["", "   ", "L10 10", "10 10", "M10", "M10 10 L", "M10 10 L 5", "M10 10 X 5 5", "M 10,,10", ",M10 10", "M,10 10", "M10 10,", "M10 10 L5 5,", "M10 10 Z 5 5", "M10 10 Z,", "M1e 2", "M10 10 L10 NaN", "M10 10 L10 Infinity", "M0 0 C 1 2 3 4 5", "M0 0 A 5 5 0 1 1 10", "M 1e999 0"]) {
    assert.equal(parseSvgPath(d), undefined, d);
    assert.deepEqual(svgPathPoints(d), [], d);
    assert.equal(svgPathBounds(d), undefined, d);
  }
});

test("points follow every curve within the tolerance and pass through every turning point", () => {
  const rand = seeded("svg-points");
  const r = () => Math.round(rand() * 400 - 200);
  for (let n = 0; n < 40; n++) {
    const d = `M${r()} ${r()} C${r()} ${r()} ${r()} ${r()} ${r()} ${r()} Q${r()} ${r()} ${r()} ${r()} A${Math.abs(r()) + 5} ${Math.abs(r()) + 5} ${r()} ${n % 2} ${(n >> 1) % 2} ${r()} ${r()} S${r()} ${r()} ${r()} ${r()} T${r()} ${r()} Z`;
    for (const tol of [0.25, 2]) {
      const pts = svgPathPoints(d, tol);
      // The points' own box is the curve's exact box.
      const b = bounds(pts);
      closeBox([b.x0, b.y0, b.x1, b.y1], box(d), 1e-6);
      // No point of the true curve is farther than the tolerance from the drawn line.
      const truth = parseSvgPath(d)!.flatMap((s) => dense(s, 600));
      let worst = 0;
      for (const p of truth) {
        let best = Infinity;
        for (let i = 1; i < pts.length; i++) best = Math.min(best, toLine(p, pts[i - 1]!, pts[i]!));
        worst = Math.max(worst, best);
      }
      assert.ok(worst <= tol * 1.01 + 1e-9, `${d} strays ${worst} at tolerance ${tol}`);
    }
  }
});

test("subpaths stay apart, and a lone moveto still counts toward the bounds", () => {
  const runs = svgPathSubpaths("M0 0 L10 0 M100 100 L110 100 Z M-5 -5");
  assert.equal(runs.length, 3);
  assert.deepEqual(runs[1], [[100, 100], [110, 100], [100, 100]]);
  assert.deepEqual(runs[2], [[-5, -5]]);
  closeBox(box("M0 0 L10 0 M100 100 L110 100 Z M-5 -5"), [-5, -5, 110, 100]);
  assert.equal(svgPathPoints("M0 0 L10 0 M100 100 L110 100").length, 4);
});

// ------------------------------------------------------------------------------------------------------------------
// Isometric drafting

const near3 = (a: Vec3, b: Vec3, eps = 1e-12) => a.every((v, i) => Math.abs(v - b[i]!) <= eps);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

test("the default projection is true isometric: axes 30 degrees off level, all shortened alike", () => {
  const ax = isoAxes();
  const deg = (p: Pt) => (Math.atan2(p[1], p[0]) * 180) / Math.PI;
  close(deg(ax.x), 30);
  close(deg(ax.y), 150);
  close(deg(ax.z), -90);
  for (const p of [ax.x, ax.y, ax.z]) close(Math.hypot(...p), Math.sqrt(2 / 3));
  close(ISO_PITCH, 54.735610317245346);
  // The viewer looks down the cube's diagonal.
  for (const v of ax.toward) close(v, 1 / Math.sqrt(3));
});

test("the projection is orthographic at any angle: page axes and the view direction are square to each other", () => {
  const rand = seeded("iso-basis");
  for (let i = 0; i < 50; i++) {
    const [a, p] = [rand() * 360 - 180, rand() * 90];
    const ax = isoAxes(a, p);
    const across: Vec3 = [ax.x[0], ax.y[0], ax.z[0]];
    const down: Vec3 = [ax.x[1], ax.y[1], ax.z[1]];
    close(dot(across, across), 1);
    close(dot(down, down), 1);
    close(dot(across, down), 0);
    close(dot(across, ax.toward), 0);
    close(dot(down, ax.toward), 0);
    // Linear: a point is the sum of its axes.
    const [x, y, z] = [rand() * 100, rand() * 100, rand() * 100];
    closePt(isoProject(x, y, z, a, p), [x * ax.x[0] + y * ax.y[0] + z * ax.z[0], x * ax.x[1] + y * ax.y[1] + z * ax.z[1]]);
  }
  // Pitch 0 is a plan, pitch 90 a front elevation.
  closePt(isoProject(3, 4, 99, 0, 0), [3, 4]);
  closePt(isoProject(3, 4, 5, 0, 90), [3, -5]);
});

// Brute force: what the viewer sees at a page point is the facing face nearest to them there.
function nearestAt(solid: IsoSolid, q: Pt, a: number, p: number) {
  const ax = isoAxes(a, p);
  const across: Vec3 = [ax.x[0], ax.y[0], ax.z[0]];
  const down: Vec3 = [ax.x[1], ax.y[1], ax.z[1]];
  const at: Vec3 = [q[0] * across[0] + q[1] * down[0], q[0] * across[1] + q[1] * down[1], q[0] * across[2] + q[1] * down[2]];
  let best: { face: IsoFace; depth: number } | undefined;
  for (const face of solid.faces) {
    if (!face.facing || !inside(q, face.pts)) continue;
    const depth = dot(face.normal, [face.world[0]![0] - at[0], face.world[0]![1] - at[1], face.world[0]![2] - at[2]]) / dot(face.normal, ax.toward);
    if (!best || depth > best.depth) best = { face, depth };
  }
  return { best, at, toward: ax.toward };
}
function hull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Pt[]) => {
    const out: Pt[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out.at(-2)!, out.at(-1)!, p) <= 1e-9) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(pts), ...half([...pts].reverse())];
}
function inside(p: Pt, poly: Pt[]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[j]!, poly[i]!];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) hit = !hit;
  }
  return hit;
}
// Painting in the given order leaves the nearest face on top at every page point; hidden lines are exactly the hidden ones.
function assertDrawnRight(solid: IsoSolid, a: number, p: number, why: string) {
  const b = solid.bounds!;
  for (let i = 1; i < 60; i++) {
    for (let j = 1; j < 60; j++) {
      const q: Pt = [b.x0 + (b.w * i) / 60 + 1e-7, b.y0 + (b.h * j) / 60 + 3e-7];
      const top = [...solid.faces].reverse().find((f) => f.facing && inside(q, f.pts));
      const { best } = nearestAt(solid, q, a, p);
      assert.equal(top?.name, best?.face.name, `${why}: painted ${top?.name} over ${best?.face.name} at ${q}`);
    }
  }
  for (const e of solid.edges) {
    for (const [kind, pieces] of [["visible", e.visible], ["hidden", e.hidden]] as const) {
      for (const [s, t] of pieces) {
        for (const u of [0.3, 0.5, 0.7]) {
          const q: Pt = [s![0] + (t![0] - s![0]) * u, s![1] + (t![1] - s![1]) * u];
          // The edge's own depth at q, from its world ends.
          const [f0, f1] = [e.from, e.to];
          const span = Math.hypot(f1[0] - f0[0], f1[1] - f0[1]);
          const along = span ? Math.hypot(q[0] - f0[0], q[1] - f0[1]) / span : 0;
          const owners = solid.faces.filter((f) => e.faces.includes(f.name));
          const world = owners[0]!.world;
          const ends = world.map((w) => ({ w, pt: owners[0]!.pts[world.indexOf(w)]! }));
          const wa = ends.find((x) => Math.hypot(x.pt[0] - f0[0], x.pt[1] - f0[1]) < 1e-9)!.w;
          const wb = ends.find((x) => Math.hypot(x.pt[0] - f1[0], x.pt[1] - f1[1]) < 1e-9)!.w;
          const point: Vec3 = [wa[0] + (wb[0] - wa[0]) * along, wa[1] + (wb[1] - wa[1]) * along, wa[2] + (wb[2] - wa[2]) * along];
          const { toward } = nearestAt(solid, q, a, p);
          const own = dot(point, toward);
          const cover = solid.faces.some((f) => f.facing && !e.faces.includes(f.name) && inside(q, f.pts) && nearestAt({ ...solid, faces: [f] }, q, a, p).best!.depth > own + 1e-6);
          const seen = owners.some((f) => f.facing) && !cover;
          assert.equal(seen, kind === "visible", `${why}: edge ${e.faces.join("/")} piece at ${q} is ${kind}`);
        }
      }
    }
  }
}

test("a box shows its top, front and right by default, lit top lightest, and paints and hides correctly", () => {
  const solid = isoBoxFaces(120, 60, 80);
  assert.equal(solid.faces.length, 6);
  assert.deepEqual(solid.faces.filter((f) => f.facing).map((f) => f.name).sort(), ["front", "right", "top"]);
  const shade = Object.fromEntries(solid.faces.map((f) => [f.name, f.shade]));
  assert.ok(shade.top! > shade.front! && shade.front! > shade.right!, JSON.stringify(shade));
  // Hidden faces are painted first.
  assert.ok(solid.faces.slice(0, 3).every((f) => !f.facing));
  // Twelve edges: the six around the outline, three where the seen faces meet, three behind.
  assert.equal(solid.edges.length, 12);
  assert.equal(solid.edges.filter((e) => e.silhouette).length, 6);
  assert.equal(solid.edges.filter((e) => e.hidden.length && !e.visible.length).length, 3);
  assert.equal(solid.edges.filter((e) => e.visible.length && !e.hidden.length).length, 9);
  // The three seen faces tile the outline exactly: their areas add up to the convex hull of the corners.
  const seen = solid.faces.filter((f) => f.facing).reduce((sum, f) => sum + Math.abs(area(f.pts)), 0);
  close(seen, Math.abs(area(hull(solid.faces.flatMap((f) => f.pts)))), 1e-6);
  // Every vertex is the projection of its corner, and the box stands on the ground at its middle.
  const top = solid.faces.find((f) => f.name === "top")!;
  top.world.forEach((w, i) => closePt(top.pts[i]!, isoProject(w[0], w[1], w[2])));
  assert.ok(near3(top.normal, [0, 0, 1]));
  closePt(isoProject(0, 0, 0), [0, 0]);
  assertDrawnRight(solid, 45, ISO_PITCH, "box");
});

test("turning the view shows other faces, always the ones whose normals face the viewer", () => {
  for (const [a, p, want] of [[135, ISO_PITCH, ["back", "right", "top"]], [-45, ISO_PITCH, ["front", "left", "top"]], [-135, 40, ["back", "left", "top"]], [45, 120, ["bottom", "front", "right"]]] as const) {
    const solid = isoBoxFaces(50, 70, 90, a, p);
    assert.deepEqual(solid.faces.filter((f) => f.facing).map((f) => f.name).sort(), [...want].sort(), `${a} ${p}`);
    const toward = isoAxes(a, p).toward;
    for (const f of solid.faces) assert.equal(f.facing, dot(f.normal, toward) > 0);
    assertDrawnRight(solid, a, p, `box at ${a}/${p}`);
  }
  assert.deepEqual(isoBoxFaces(0, 10, 10).faces, []);
});

test("an extruded profile keeps its face, gets one side per edge, and resolves its own overlaps and hidden lines", () => {
  // An L: a foot along the ground and an upright on the left, as drawn on the page (y down).
  const profile: Pt[] = [[0, 0], [100, 0], [100, -20], [20, -20], [20, -100], [0, -100], [0, 0]];
  for (const [a, p] of [[45, ISO_PITCH], [-45, ISO_PITCH], [-30, 70], [20, 30], [160, 50]] as const) {
    const solid = isoExtrude(profile, 60, a, p);
    assert.equal(solid.faces.length, 8, "front, back and six sides");
    const front = solid.faces.find((f) => f.name === "front")!;
    // The face stands in the front plane, page y becoming height.
    front.world.forEach((w, i) => {
      assert.equal(w[1], 0);
      closePt(front.pts[i]!, isoProject(profile[i]![0], 0, -profile[i]![1], a, p));
    });
    const back = solid.faces.find((f) => f.name === "back")!;
    assert.ok(back.world.every((w) => w[1] === -60));
    // Side normals point out of the profile.
    const foot = solid.faces.find((f) => f.name === "side0")!;
    assert.ok(near3(foot.normal, [0, 0, -1]), `the bottom faces down: ${foot.normal}`);
    const step = solid.faces.find((f) => f.name === "side2")!;
    assert.ok(near3(step.normal, [0, 0, 1]), `the foot's top faces up: ${step.normal}`);
    assertDrawnRight(solid, a, p, `L at ${a}/${p}`);
  }
  // Seen from the upright's side, the upright hides part of the foot's far edge: an edge both drawn and hidden.
  const shaded = isoExtrude(profile, 60, -45, ISO_PITCH);
  assert.ok(shaded.edges.some((e) => e.visible.length && e.hidden.length), "some edge is partly hidden");
  // The winding of the profile does not matter: the same normals face the viewer.
  const normals = (solid: IsoSolid) => solid.faces.filter((f) => f.facing).map((f) => f.normal.map((v) => v.toFixed(6)).join(",")).sort();
  assert.deepEqual(normals(isoExtrude([...profile].reverse(), 60)), normals(isoExtrude(profile, 60)));
});

test("a negative depth extrudes forward, zero depth is the flat face, and degenerate profiles give nothing", () => {
  const sq: Pt[] = [[0, 0], [10, 0], [10, -10], [0, -10]];
  const forward = isoExtrude(sq, -30);
  assert.ok(forward.faces.find((f) => f.name === "back")!.world.every((w) => w[1] === 30));
  assert.ok(near3(forward.faces.find((f) => f.name === "front")!.normal, [0, -1, 0]));
  const flat = isoExtrude(sq, 0);
  assert.equal(flat.faces.length, 1);
  assert.equal(flat.edges.length, 4);
  assert.deepEqual(isoExtrude([[0, 0], [1, 1]], 10).faces, []);
  assert.deepEqual(isoExtrude([[0, 0], [1, 1], [2, 2]], 10).faces, []);
  assert.deepEqual(isoSolid([]).faces, []);
  // Collinear profile points make no seam between their two coplanar sides.
  const seamless = isoExtrude([[0, 0], [5, 0], [10, 0], [10, -10], [0, -10]], 10);
  assert.equal(seamless.faces.length, 6, "the straight run is one side");
  assert.equal(seamless.edges.length, 12, "a box's twelve edges");
});
