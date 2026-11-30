import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compile } from "../core/compile.ts";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, Resolved, Scene, Theme } from "../core/types.ts";
import { apply, IDENTITY, local, mul, type Mat } from "../motion/matrix.ts";
import { safeArea } from "../language/layout.ts";
import { languagePrompt } from "../language/author.ts";
import { build, formatProblems } from "../language/build.ts";
import { bundled } from "../render/bundle.ts";
import { themeFrom } from "../render/theme.ts";
import { apart, contrast, over } from "../style/color.ts";
import { captionSafeBottom, editorialKit, editorialPart } from "./editorial.ts";

const words = Array.from({ length: 24 }, (_, i) => ({ start: i * 0.5 }));

function makeCtx(theme: Theme, overrides: Partial<CompileContext> = {}): CompileContext {
  return {
    fps: 30,
    width: 1080,
    height: 1920,
    frames: 180,
    words,
    theme,
    kits: [editorialKit],
    ...overrides,
  };
}

const find = (roots: Resolved[], id: string): Resolved | undefined => {
  for (const r of roots) {
    if (r.id === id) return r;
    const hit = find(r.children, id);
    if (hit) return hit;
  }
  return undefined;
};

const at = (scene: Scene, frame: number, id: string) => {
  const hit = find(evaluate(scene, frame), id);
  assert.ok(hit, `expected node ${id} at frame ${frame}`);
  return hit.props;
};

const hexAlpha = (hex: string, alpha: number) => `${hex}${Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, "0")}`;

function worldBottomY(roots: Resolved[], id: string): number {
  let found: { node: Resolved; oy: number } | undefined;
  const walk = (list: Resolved[], oy: number) => {
    for (const r of list) {
      const y = oy + Number(r.props.y ?? 0);
      if (r.id === id) {
        found = { node: r, oy: y };
        return;
      }
      walk(r.children, y);
      if (found) return;
    }
  };
  walk(roots, 0);
  assert.ok(found, `expected ${id}`);
  let maxY = -Infinity;
  const collect = (r: Resolved, oy: number) => {
    const pts = r.props.points;
    if (Array.isArray(pts)) {
      for (let i = 1; i < pts.length; i += 2) maxY = Math.max(maxY, oy + pts[i]!);
    }
    if (r.kind === "text") {
      const size = Number(r.props.size ?? 40);
      maxY = Math.max(maxY, oy + size * 0.5);
    }
    for (const c of r.children) collect(c, oy + Number(c.props.y ?? 0));
  };
  collect(found.node, found.oy);
  return maxY;
}

test("editorialKit docs are compact, self-describing, and fit comfortably within the prompt budget", () => {
  const kinds = Object.keys(editorialKit.kinds ?? {});
  const behaviors = Object.keys(editorialKit.behaviors ?? {});
  assert.deepEqual(kinds.sort(), ["clipping", "liftout", "lower-third", "route-pin"]);
  assert.deepEqual(behaviors.sort(), ["highlight", "lift", "reveal-card", "route-trace"]);

  let totalBytes = 0;
  for (const name of [...kinds, ...behaviors]) {
    const doc = editorialKit.docs?.[name];
    assert.ok(doc && doc.length > 35, `missing doc for ${name}`);
    assert.ok(!doc.includes("—"), `doc for ${name} should not contain em dashes`);
    totalBytes += Buffer.byteLength(doc, "utf8");
  }
  assert.ok(totalBytes < 1600, `editorialKit docs should stay compact (${totalBytes} bytes)`);

  const guide = languagePrompt({ ctx: makeCtx(themeFrom("documentary")) });
  for (const kind of kinds) assert.ok(guide.includes(`\`${kind}\`:`), `guide should teach ${kind}`);
  // The language reference is opened on demand; the inline system prompt has its own size guard (PROMPT_BYTES).
  const base = languagePrompt({ ctx: { ...makeCtx(themeFrom("documentary")), kits: [] } });
  assert.ok(Buffer.byteLength(guide) - Buffer.byteLength(base) < 1600);
});

test("clipping creates archival paper excerpt with vivid, legible highlighter sweep across dark and light themes", () => {
  for (const styleName of ["documentary", "ink", "atlas"]) {
    const theme = themeFrom(styleName);
    const ctx = makeCtx(theme);
    const make = (p: number) =>
      compile(
        {
          steps: [
            {
              at: 0,
              enter: "none",
              add: [
                {
                  id: "c1",
                  kind: "clipping",
                  props: { x: 540, y: 760 },
                  data: {
                    source: "Cable 47-B · Archival Copy",
                    date: "14 OCT 1968",
                    text: "The coastal survey ==confirmed the submerged ridge== extended twelve miles beyond the ==treaty boundary== marked in ink.",
                    cite: "Folio 19, Box 4",
                    p,
                  },
                },
              ],
            },
          ],
        },
        ctx,
      );

    const s0 = make(0);
    const sMid = make(0.5);
    const sFull = make(1);

    const paper = at(sFull, 0, editorialPart.clipping.paper("c1"));
    const line0 = at(sFull, 0, editorialPart.clipping.line("c1", 0));
    const mark0 = at(sFull, 0, editorialPart.clipping.mark("c1", 0));

    assert.equal(line0.halo, 0, "excerpt text disables halo over translucent highlight");
    assert.ok(Number(mark0.z) < Number(line0.z), "highlighter renders behind text ink");
    assert.ok(Number(paper.shadowBlur) > 0 && Number(paper.shadowOpacity) > 0, "paper card has elevation shadow");

    const paperFill = String(paper.fill);
    const textColor = String(line0.color);
    const markFill = String(mark0.fill);
    const markAlpha = Number(mark0.fillOpacity);
    const shownMark = over(hexAlpha(markFill, markAlpha), paperFill);

    assert.ok(contrast(textColor, paperFill) >= 7, `${styleName}: sharp text contrast on paper`);
    assert.ok(contrast(textColor, shownMark) >= 5.2, `${styleName}: text stays crisp through translucent highlight`);
    assert.ok(apart(shownMark, paperFill) >= 0.32, `${styleName}: highlighter is vivid and never washed out`);

    // Progressive sweep check across p=0, p=0.5, p=1.
    const markIds = sFull.nodes.filter((n) => n.id.startsWith("c1.mark.")).map((n) => n.id);
    assert.ok(markIds.length >= 2, "two highlighted phrases produce multiple mark segments");
    const sumScale = (s: Scene) => markIds.reduce((sum, id) => sum + Number(at(s, 0, id).scaleX ?? 0), 0);
    assert.equal(sumScale(s0), 0);
    assert.ok(sumScale(sMid) > 0.2 && sumScale(sMid) < markIds.length - 0.1, "p=0.5 sweeps midway through spans");
    assert.equal(sumScale(sFull), markIds.length);
  }
});

test("clipping highlight behavior sweeps spans smoothly on frame ranges and word indices", () => {
  const ctx = makeCtx(themeFrom("documentary"));
  const scene = compile(
    {
      steps: [
        {
          at: 0,
          enter: "none",
          add: [
            {
              id: "c",
              kind: "clipping",
              props: { x: 540, y: 720 },
              data: {
                text: "Witness testimony placed the vessel near Harbor Nine before midnight.",
                highlights: ["Harbor Nine", "before midnight"],
                p: 0,
              },
            },
          ],
        },
        {
          at: 10,
          play: [{ behavior: "highlight", target: "c", args: { at: "@2,@4" } }],
        },
      ],
    },
    ctx,
  );

  // @2 = 1.0s = frame 30, @4 = 2.0s = frame 60
  assert.equal(at(scene, 20, editorialPart.clipping.mark("c", 0)).scaleX, 0);
  const mid0 = Number(at(scene, 42, editorialPart.clipping.mark("c", 0)).scaleX);
  assert.ok(mid0 > 0.1 && mid0 <= 1, `first highlight sweeps after @2 (got ${mid0})`);
  assert.equal(at(scene, 50, editorialPart.clipping.mark("c", 1)).scaleX, 0, "second highlight waits for @4");
  assert.equal(at(scene, 100, editorialPart.clipping.mark("c", 0)).scaleX, 1);
  assert.equal(at(scene, 100, editorialPart.clipping.mark("c", 1)).scaleX, 1);

  assert.throws(() => editorialKit.kinds!.clipping!({ id: "bad", kind: "clipping", data: { text: "   " } }, ctx), /needs text/);
});

test("liftout renders museum mat framing, restrained tilt, backdrop dim, and camera parallax separation", () => {
  const ctx = makeCtx(themeFrom("documentary"));
  const scene = compile(
    {
      steps: [
        {
          at: 0,
          enter: "none",
          add: [
            {
              id: "l1",
              kind: "liftout",
              props: { x: 540, y: 780 },
              data: {
                title: "Manifest Stamp #412",
                detail: "Customs seal issued at the northern pier showing revised tonnage figures.",
                badge: "2.4x DETAIL",
                caption: "Port Ledger, Entry 412",
                meta: "PLATE III",
                dim: 0.52,
              },
            },
          ],
        },
        { at: 5, play: [{ behavior: "lift", target: "l1", args: { frames: 24, depth: -0.18 } }] },
        { at: 35, set: { camera: { panX: 640, panY: 920, zoom: 1.15, yaw: 12 } }, move: { frames: 30, ease: "smooth" } },
      ],
    },
    ctx,
  );

  // Restrained default tilt lies within 1-2 degrees, mat carries realistic elevation shadow, backdrop dims cleanly.
  const cardSettled = at(scene, 32, editorialPart.liftout.card("l1"));
  const matSettled = at(scene, 32, editorialPart.liftout.mat("l1"));
  const veilSettled = at(scene, 32, editorialPart.liftout.backdrop("l1"));

  assert.ok(Math.abs(Number(cardSettled.rotate)) >= 1 && Math.abs(Number(cardSettled.rotate)) <= 2, "restrained 1-2 deg tilt");
  assert.ok(Number(matSettled.shadowY) >= 18 && Number(matSettled.shadowBlur) >= 36, "realistic elevation shadow");
  assert.equal(veilSettled.fillOpacity, 0.52, "backdrop dims cleanly");
  assert.equal(veilSettled.points, undefined, "backdrop uses SVG d so layout bounds measure only the lifted card");
  assert.ok(typeof veilSettled.d === "string" && veilSettled.d.startsWith("M"));

  // Camera yaw/pan moves the card via parallaxConstraint relative to rest.
  const cardAtCamEnd = at(scene, 65, editorialPart.liftout.card("l1"));
  assert.notEqual(cardAtCamEnd.x, cardSettled.x, "parallaxConstraint shifts lifted card under camera movement");
  assert.ok(Number(cardAtCamEnd.scaleX) > 1, "negative parallax depth scales lifted card subtly closer to lens");

  // Explicit tilt=0 stays dead level and image src + crop works cleanly.
  const imgNodes = editorialKit.kinds!.liftout!(
    {
      id: "l2",
      kind: "liftout",
      data: { src: "data:image/png;base64,iVBORw0KGgo=", crop: [0.1, 0.2, 0.5, 0.5], tilt: 0, badge: "ZOOM" },
    },
    ctx,
  );
  assert.equal(imgNodes.find((n) => n.id === editorialPart.liftout.card("l2"))?.props?.rotate, 0);
  const img = imgNodes.find((n) => n.id === editorialPart.liftout.image("l2"));
  assert.ok(img && img.kind === "image");
  assert.deepEqual(img.props?.crop, [0.1, 0.2, 0.5, 0.5]);
});

test("lower-third clamps direct placement above the shared caption boundary", () => {
  for (const styleName of ["documentary", "ink"]) {
    const ctx = makeCtx(themeFrom(styleName));
    for (const requestedY of [undefined, 1380, 1580, 1750, 1900]) {
      const scene = compile(
        {
          steps: [
            {
              at: 0,
              enter: "none",
              add: [
                {
                  id: "lt",
                  kind: "lower-third",
                  props: requestedY === undefined ? {} : { y: requestedY },
                  data: {
                    kicker: "Archival Interview",
                    date: "1974",
                    title: "Dr. Elena Vasquez",
                    subtitle: "Chief Hydrographer · Coastal Survey Office",
                  },
                },
              ],
            },
          ],
        },
        ctx,
      );

      const roots = evaluate(scene, 0);
      const rootProps = at(scene, 0, "lt");
      const y = Number(rootProps.y);
      const h = Number(rootProps.h);
      const bottom = worldBottomY(roots, "lt");

      assert.ok(y + h < captionSafeBottom(ctx.width, ctx.height), `${styleName} y=${requestedY}: y+h (${y + h}) must stay < ${captionSafeBottom(ctx.width, ctx.height)}`);
      assert.ok(bottom < captionSafeBottom(ctx.width, ctx.height), `${styleName} y=${requestedY}: rendered bottom (${bottom}) must stay < ${captionSafeBottom(ctx.width, ctx.height)}`);

      const plate = at(scene, 0, editorialPart.lowerThird.plate("lt"));
      const title = at(scene, 0, editorialPart.lowerThird.title("lt"));
      assert.ok(contrast(String(title.color), String(plate.fill)) >= 7, `${styleName}: high-contrast lower-third label`);
    }
  }

  // Scales safe ceiling proportionally on smaller vertical canvases too.
  const smallCtx = makeCtx(themeFrom("documentary"), { width: 720, height: 1280 });
  const smallScene = compile(
    { steps: [{ at: 0, enter: "none", add: [{ id: "lt", kind: "lower-third", props: { y: 1200 }, data: { title: "Archive Tape 02" } }] }] },
    smallCtx,
  );
  const root = at(smallScene, 0, "lt");
  assert.ok(Number(root.y) + Number(root.h) < captionSafeBottom(720, 1280));

  // Broadcast reveal behavior animates bar -> plate -> title cleanly.
  const animScene = compile(
    {
      steps: [
        { at: 0, enter: "none", add: [{ id: "lt", kind: "lower-third", data: { kicker: "SOURCE", title: "Harbor Logbook", subtitle: "Recorded Oct 1968" } }] },
        { at: 10, play: [{ behavior: "reveal-card", target: "lt", args: { frames: 20 } }] },
      ],
    },
    makeCtx(themeFrom("documentary")),
  );
  assert.equal(at(animScene, 0, editorialPart.lowerThird.plate("lt")).opacity, 0);
  assert.equal(at(animScene, 40, editorialPart.lowerThird.plate("lt")).opacity, 1);
  assert.equal(at(animScene, 40, editorialPart.lowerThird.title("lt")).opacity, 1);
});

test("route-pin animates progressive route trace, stamps anchored pins on arrival, and draws organic brackets", () => {
  const ctx = makeCtx(themeFrom("documentary"));
  const waypoints = [
    { id: "a", x: 180, y: 1120, label: "NORTH PIER" },
    { id: "b", x: 480, y: 820, label: "STATION 4", note: "02:15" },
    { id: "c", x: 840, y: 540, label: "OUTER SHOAL" },
  ];
  const brackets = [{ from: "b", to: "c", label: "DISPUTED SECTOR", side: "both" as const }];

  const scene = compile(
    {
      steps: [
        {
          at: 0,
          enter: "none",
          add: [
            {
              id: "r1",
              kind: "route-pin",
              data: { waypoints, brackets, dashed: true, showTrack: true, p: 0 },
            },
          ],
        },
        { at: 10, play: [{ behavior: "route-trace", target: "r1", args: { frames: 60 } }] },
      ],
    },
    ctx,
  );

  // Before trace starts: route is empty and pins are hidden.
  assert.equal(at(scene, 5, editorialPart.routePin.route("r1")).trimEnd, 0);
  assert.equal(at(scene, 5, editorialPart.routePin.pin("r1", 1)).opacity, 0);
  assert.equal(at(scene, 5, editorialPart.routePin.pin("r1", 2)).opacity, 0);

  // Mid-trace: route is partially drawn, pin 0 is stamped, pin 2 has not arrived yet.
  const midTrim = Number(at(scene, 40, editorialPart.routePin.route("r1")).trimEnd);
  assert.ok(midTrim > 0.3 && midTrim < 0.7, `mid-trace trimEnd should be partial (got ${midTrim})`);
  assert.equal(at(scene, 40, editorialPart.routePin.pin("r1", 0)).opacity, 1);
  assert.equal(at(scene, 40, editorialPart.routePin.pin("r1", 2)).opacity, 0);

  // After trace finishes: full route drawn, all pins stamped & settled at scale 1, organic brackets drawn.
  assert.equal(at(scene, 95, editorialPart.routePin.route("r1")).trimEnd, 1);
  for (let i = 0; i < waypoints.length; i++) {
    const p = at(scene, 95, editorialPart.routePin.pin("r1", i));
    assert.equal(p.opacity, 1);
    assert.ok(Math.abs(Number(p.scaleX) - 1) < 1e-4, `pin ${i} settles cleanly to scale 1`);
  }
  const brLeft = at(scene, 95, `${editorialPart.routePin.bracket("r1", 0)}.left`);
  const brRight = at(scene, 95, `${editorialPart.routePin.bracket("r1", 0)}.right`);
  assert.equal(brLeft.smooth, 1, "organic bracket uses smooth curve");
  assert.equal(brLeft.trimEnd, 1);
  assert.equal(brRight.trimEnd, 1);
  const bracketPoints = [...brLeft.points as number[], ...brRight.points as number[]];
  const label = at(scene, 95, "r1.label.1");
  const labelBg = at(scene, 95, "r1.label.1.bg").points as number[];
  const labelTop = Number(label.y) + Math.min(...labelBg.filter((_, i) => i % 2 === 1));
  assert.ok(Math.min(...bracketPoints.filter((_, i) => i % 2 === 1)) < labelTop - 20, "brackets leave room above route labels");


  assert.throws(() => editorialKit.kinds!["route-pin"]!({ id: "bad", kind: "route-pin", data: { waypoints: [] } }, ctx), /needs waypoints/);
});

test("all four editorialKit kinds compile cleanly through the scene language build()", async () => {
  const ctx = makeCtx(themeFrom("documentary"), { frames: 240 });
  const src = [
    `@0`,
    `clipping c1 text="The 1968 survey ==confirmed the boundary shift== near the ridge." source="ARCHIVAL CABLE" date="OCT 1968" p=1`,
    `@4`,
    `liftout l1 title="Exhibit A" detail="Detail magnification plate from survey folio." badge="2.5x" caption="Survey Folio" dim=0.5`,
    `@8`,
    `lower-third lt1 title="Dr. Elena Vasquez" subtitle="Chief Hydrographer" kicker="INTERVIEW" date="1974"`,
    `@12`,
    `route-pin rp1 waypoints=[{"x":200,"y":1000,"label":"PIER 2"},{"x":540,"y":720,"label":"BUOY 9"},{"x":840,"y":520,"label":"SHOAL"}] brackets=[{"from":1,"to":2,"label":"ZONE B"}] p=1`,
  ].join("\n");

  const res = await build(src, { ctx });
  assert.deepEqual(res.problems, [], formatProblems(res.problems));
  assert.ok(res.scene && res.scene.nodes.length > 20);
});

test("route arrivals follow eased distance on uneven and curved paths; full static progress settles every pin", () => {
  for (const smooth of [false, true]) {
    const ctx = makeCtx(themeFrom("documentary"));
    const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 900 }];
    const add = { id: "r", kind: "route-pin", data: { waypoints: points, smooth, p: 0 } };
    const scene = compile({ steps: [{ at: 0, enter: "none", add: [add] }, { at: 10, play: [{ behavior: "route-trace", target: "r", args: { frames: 100, ease: "in" } }] }] }, ctx);
    const route = at(scene, 0, "r.route").points as number[];
    let length = 0, distance = 0;
    for (let i = 2; i < route.length; i += 2) {
      length += Math.hypot(route[i]! - route[i - 2]!, route[i + 1]! - route[i - 1]!);
      if (route[i] === 100 && route[i + 1] === 0) distance = length;
    }
    const arrival = distance / length;
    for (let f = 10; f <= 110; f++) {
      const trim = Number(at(scene, f, "r.route").trimEnd);
      if (trim < arrival - 1e-6) assert.equal(at(scene, f, "r.pin.1").opacity, 0, `pin cannot precede the trace at ${f}`);
    }
    assert.equal(at(scene, 100, "r.pin.1").opacity, 1);
    const full = compile({ steps: [{ at: 0, enter: "none", add: [{ ...add, data: { ...add.data, p: 1 } }] }] }, ctx);
    for (let i = 0; i < 3; i++) {
      assert.equal(at(full, 0, `r.pin.${i}`).opacity, 1);
      assert.equal(at(full, 0, `r.pin.${i}`).scaleX, 1);
    }
  }
});

// Include the parents' translation and scale, as the scene language positions expanded kit parts in slots.
function plateBottom(scene: Scene, id: string): number {
  let bottom = -Infinity;
  const walk = (nodes: Resolved[], parent: Mat) => {
    for (const n of nodes) {
      const matrix = mul(parent, local({ x: Number(n.props.x ?? 0), y: Number(n.props.y ?? 0), rotate: Number(n.props.rotate ?? 0), skew: Number(n.props.skew ?? 0), scaleX: Number(n.props.scaleX ?? 1), scaleY: Number(n.props.scaleY ?? 1) }));
      if (n.id === id) {
        const pts = n.props.points as number[];
        for (let i = 0; i < pts.length; i += 2) bottom = Math.max(bottom, apply(matrix, [pts[i]!, pts[i + 1]!])[1]);
      }
      walk(n.children, matrix);
    }
  };
  walk(evaluate(scene, 0), IDENTITY);
  return bottom;
}

test("lower-third stays within the shared safe area through DSL layout on portrait, square and landscape canvases", async () => {
  for (const [width, height] of [[1080, 1920], [720, 1280], [1920, 1080], [1080, 1080]]) {
    const ctx = makeCtx(themeFrom("documentary"), { width, height });
    const res = await build('@0\nlower-third lt title="Synthetic interview fixture" subtitle="An attribution with a long descriptive role" kicker="TEST ONLY"', { ctx });
    assert.deepEqual(res.problems, [], formatProblems(res.problems));
    assert.ok(res.scene);
    assert.ok(plateBottom(res.scene, "lt.plate") <= captionSafeBottom(width, height) + 1);
    assert.equal(captionSafeBottom(width, height), safeArea(width, height).y + safeArea(width, height).h / 2);
    const direct = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "lt", kind: "lower-third", data: { title: "Test", y: height } }] }] }, ctx);
    assert.ok(plateBottom(direct, "lt.plate") < captionSafeBottom(width, height));
  }
});

const CHROME = process.env.OPENSOURCEBOOK_CHROME;
test("representative editorial states render through Remotion with source and crop fixtures", { skip: !CHROME || !existsSync(CHROME) }, async () => {
  const { openBrowser, renderStill, selectComposition } = await import("@remotion/renderer");
  const serveUrl = await bundled(join(import.meta.dirname, "../render/preview.tsx"));
  const browser = await openBrowser("chrome", { browserExecutable: CHROME!, chromiumOptions: { gl: "angle" } });
  const dir = process.env.EDITORIAL_EVIDENCE_DIR ?? mkdtempSync(join(tmpdir(), "editorial-kit-stills-"));
  mkdirSync(dir, { recursive: true });
  // Synthetic calibration image, used only in tests; its crop grid makes an incorrect detail window visible.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#203a50"/><path d="M0 400H1200M600 0V800" stroke="#ebc46a" stroke-width="10"/><circle cx="800" cy="280" r="110" fill="#dc755c"/><text x="640" y="480" fill="white" font-size="40">SYNTHETIC CROP GRID</text><text x="60" y="100" fill="white" font-size="36">TEST ONLY</text></svg>';
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  try {
    const theme = themeFrom("documentary");
    const ctx = makeCtx(theme, { frames: 180 });
    const clipping = { id: "c", kind: "clipping", props: { x: 540, y: 760 }, data: { source: "SYNTHETIC TEST EXCERPT", date: "TEST ONLY", text: "This synthetic excerpt checks ==progressive word highlighting== across a wrapped line, while ==the original ink remains clear== on the paper.", cite: "Layout fixture, not source evidence", p: 0, size: 46 } };
    const route = { id: "r", kind: "route-pin", data: { waypoints: [{ x: 200, y: 1100, label: "TEST A" }, { x: 440, y: 650, label: "TEST B" }, { x: 820, y: 850, label: "TEST C" }], brackets: [{ from: 1, to: 2, label: "TEST REGION" }], smooth: true, p: 0 } };
    const scenes: [string, Scene, number][] = [];
    const c = compile({ steps: [{ at: 0, enter: "none", add: [clipping] }, { at: 10, play: [{ behavior: "highlight", target: "c", args: { frames: 90 } }] }] }, ctx);
    scenes.push(["clipping-start", c, 0], ["clipping-mid", c, 45], ["clipping-full", c, 110]);
    const r = compile({ steps: [{ at: 0, enter: "none", add: [route] }, { at: 10, play: [{ behavior: "route-trace", target: "r", args: { frames: 90 } }] }] }, ctx);
    scenes.push(["route-mid", r, 55], ["route-full", r, 140]);
    const l = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "l", kind: "liftout", props: { x: 540, y: 760 }, data: { src, srcW: 1200, srcH: 800, crop: [0.5, 0.1, 0.45, 0.6], w: 850, h: 650, caption: "Synthetic crop calibration", meta: "TEST ONLY", tilt: -1.5, badge: "DETAIL" } }, { id: "lt", kind: "lower-third", data: { title: "Synthetic interview fixture", subtitle: "Caption clearance and attribution test", kicker: "TEST ONLY" } }] }] }, ctx);
    scenes.push(["liftout-lower-third", l, 0]);
    const dsl = await build('@0\nclipping c text="Synthetic text with ==highlighted words== for layout inspection." source="TEST ONLY"\n@4\nlower-third lt title="Synthetic attribution" kicker="TEST ONLY"', { ctx });
    assert.deepEqual(dsl.problems, [], formatProblems(dsl.problems));
    scenes.push(["dsl-lower-third", dsl.scene!, 90]);
    for (const [name, scene, frame] of scenes) {
      const inputProps = { scene, theme };
      const composition = await selectComposition({ serveUrl, id: "Scene", inputProps, puppeteerInstance: browser });
      const output = join(dir, `${name}.png`);
      await renderStill({ serveUrl, composition, inputProps, frame, imageFormat: "png", scale: 0.5, output, puppeteerInstance: browser });
      assert.ok(statSync(output).size > 5000);
      assert.deepEqual([...readFileSync(output).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    }
  } finally {
    await browser.close({ silent: true });
    if (!process.env.EDITORIAL_EVIDENCE_DIR) rmSync(dir, { recursive: true, force: true });
  }
});
