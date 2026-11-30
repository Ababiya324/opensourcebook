// The abilities documentaries need, as general words of the language: pictures that fill the frame, the camera, marks
// at places inside a thing, cuts and entrances.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, Resolved, Scene } from "../core/types.ts";
import { themeFrom } from "../render/theme.ts";
import { build, formatProblems } from "./build.ts";
import { KITS } from "../kits/index.ts";

const words = Array.from({ length: 60 }, (_, i) => ({ start: i * 0.5 }));
const ctx: CompileContext = { fps: 30, width: 1080, height: 1920, frames: 900, words, theme: { colors: { ink: "#111111", accent: "#ff0000", paper: "#ffffff", highlight: "#ffff00" }, fonts: { title: "a", body: "b" }, moveFrames: 10, ease: "linear" } };
const pics = { assets: { photo: "/a.jpg", other: "/b.jpg" } };
const ok = async (src: string, extra = {}) => {
  const r = await build(src, { ctx, ...extra });
  assert.deepEqual(r.problems, [], formatProblems(r.problems));
  return r.scene!;
};
const bad = async (src: string, extra = {}) => {
  const r = await build(src, { ctx, ...extra });
  assert.ok(r.problems.length, "expected problems");
  return formatProblems(r.problems);
};
const find = (list: Resolved[], id: string): Resolved | undefined => {
  for (const r of list) {
    if (r.id === id) return r;
    const hit = find(r.children, id);
    if (hit) return hit;
  }
};
const at = (s: Scene, f: number, id: string) => find(evaluate(s, f), id);

test("a picture can fill the frame, behind the arrangement, taking no room in it", async () => {
  const s = await ok(`@0\nimage p asset=photo w=1000 h=1000 frame=fill\ntext t "over it" role=caption\n`, pics);
  const p = at(s, 30, "p")!;
  assert.equal(p.props.w, 1920);
  assert.equal(p.props.h, 1920);
  assert.equal(p.props.z, -2);
  const fit = await ok(`@0\nimage p asset=photo w=1000 h=500 frame=fit\n`, pics);
  assert.equal(at(fit, 30, "p")!.props.w, 1080);
  assert.match(await bad(`@0\ntext t "x" frame=fill\n`), /no setting "frame"/);
});

test("the camera frames a place inside a picture and never shows past the picture's edges", async () => {
  const s = await ok(`@0\nimage p asset=photo w=1080 h=1920 frame=fill\n@2 keep\ncamera p at=0.8,0.8,1,1 frames=10\n`, pics);
  const cam = at(s, 60, "camera")!;
  const zoom = cam.props.scaleX as number;
  assert.ok(zoom > 3, String(zoom));
  const right = (cam.props.x as number) + 1080 * zoom;
  const bottom = (cam.props.y as number) + 1920 * zoom;
  assert.ok(right >= 1080 - 0.5 && bottom >= 1920 - 0.5, `${right} ${bottom}`);
  // A plain state with no camera of its own goes back to rest.
  const back = await ok(`@0\nimage p asset=photo w=1080 h=1920 frame=fill\ncamera p zoom=2\n@4\ntext t "next"\n`, pics);
  assert.equal(at(back, 200, "camera")!.props.scaleX, 1);
  const drift = await ok(`@0\nimage p asset=photo frame=fill\ncamera zoom=1.1 drift=0.05\n`, pics);
  assert.ok((at(drift, 600, "camera")!.props.scaleX as number) > (at(drift, 30, "camera")!.props.scaleX as number));
});

test("marks and tags at a place inside a picture belong to it, and words on a picture sit on a card", async () => {
  const s = await ok(`@0\nimage p asset=photo w=1000 h=1000 frame=fill\nmark ring p at=0.2,0.2,0.4,0.4\nmark dots p at=0.1,0.1,0.5,0.5,0.9,0.9\nmark arrow p at=0.1,0.9,0.5,0.5\ntag p "here" at=0.5,0.5\n`, pics);
  const kids = at(s, 60, "p")!.children.map((c) => c.id);
  for (const id of ["mark.ring.p.l3", "mark.dots.p.l4", "mark.dots.p.l4.2", "mark.dots.p.l4.3", "mark.arrow.p.l5.head", "tag.p.l6", "tag.p.l6.back"]) assert.ok(kids.includes(id), `${id} in ${kids}`);
  assert.match(await bad(`@0\nimage p asset=photo\nmark line p\n`, pics), /needs at=/);
  assert.match(await bad(`@0\nimage p asset=photo\nmark ring p at=0.2,3\n`, pics), /at= is/);
});

test("a cut changes everything on its frame, and nothing shows before its moment", async () => {
  const s = await ok(`@0\nimage a asset=photo frame=fill\n@4 cut\nimage b asset=other frame=fill\n`, pics);
  const f = 4 * 15;
  assert.equal(at(s, f - 2, "b")!.props.opacity, 0);
  assert.equal(at(s, f, "b")!.props.opacity, 1);
  assert.equal(at(s, f, "a")!.props.opacity, 0);
  const none = await ok(`@0\ntext a "first"\n@4 keep enter=none\ntext b "later"\n`);
  assert.equal(at(none, 10, "b")!.props.opacity, 0);
});

test("things can arrive their own way: slide, rise, slam, and an arrangement on a panel arrives as one", async () => {
  const s = await ok(`@0\nbox a "x" enter=slide\nstack c back=paper enter=rise\n  text t "card"\n`);
  assert.ok((at(s, 1, "a")!.props.x as number) > 1080);
  assert.ok(Math.abs((at(s, 200, "a")!.props.x as number) - (at(s, 300, "a")!.props.x as number)) < 1);
  assert.ok((at(s, 1, "c.back")!.props.y as number) > (at(s, 200, "c.back")!.props.y as number) + 500);
  const slam = await ok(`@0\nhuge l enter=slam: w=BIG\n`);
  assert.ok((at(slam, 1, "w")!.props.scaleX as number) > 1.5);
  assert.ok(Math.abs((at(slam, 120, "w")!.props.scaleX as number) - 1) < 0.02);
});

test("an arrow from a thing to itself turns around it", async () => {
  const s = await ok(`@0\ncircle m "moon"\narrow m -> m "spin"\n`);
  const pts = at(s, 60, "arrow.m.m")!.props.points as number[];
  assert.ok(Math.max(...pts.filter((_, i) => i % 2 === 0)) > (at(s, 60, "m")!.props.x as number) + 50);
});

test("a build lists the steps each truth thing computed", async () => {
  const kctx = { ...ctx, kits: KITS };
  const scene = `@0\nsort s data=[3,1,2]\n@2 keep\ndo steps s until=@20\n`;
  const r = await build(scene, { ctx: kctx });
  assert.deepEqual(r.problems, [], formatProblems(r.problems));
  assert.equal(r.truth?.[0]?.id, "s");
  assert.ok(r.truth![0]!.steps.length > 1);
});

test("a tag on a full-bleed photo stays accepted and on-target after a camera push-in past the rest frame", async () => {
  const docTheme = themeFrom("documentary");
  const docCtx: CompileContext = { ...ctx, theme: docTheme };
  const mapDataUrl = `data:image/png;base64,${readFileSync(new URL("../../test/fixtures/documentary-map.png", import.meta.url)).toString("base64")}`;
  const docPics = { assets: { photo: mapDataUrl } };

  // Documentary repro: camera pushes into the right side of a full-bleed photo, then tags a detail inside the view.
  const base = await build(
    `@0\nimage photo asset=photo w=1200 h=1320 frame=fill\ncamera photo at=0.50,0.20,0.95,0.60 frames=60\n@3 keep\ntag photo "gate" at=0.71,0.46\n`,
    { ctx: docCtx, ...docPics },
  );
  assert.deepEqual(base.problems, [], formatProblems(base.problems));

  // Tight push-in near the right edge of the 1200x1320 photo (camera view lies mostly past x=1080 in scene coords).
  const tight = await build(
    `@0\nimage photo asset=photo w=1200 h=1320 frame=fill\ncamera photo at=0.80,0.40,0.98,0.55 frames=60\n@3 keep\ntag photo "gate" at=0.89,0.47\n`,
    { ctx: docCtx, ...docPics },
  );
  assert.deepEqual(tight.problems, [], formatProblems(tight.problems));
  const tightTag = at(tight.scene!, 90, "tag.photo.l5")!;
  // Photo width is 1920 * 1200/1320 = 1745.5; at=0.89 is local x = (0.89 - 0.5) * 1745.5 = +680.7.
  // Previously roomNow clamped r to ctx.width (1080), which collapsed across and shoved/refused the tag.
  assert.ok(Math.abs(Number(tightTag.props.x) - 680.7) < 30, `tag stayed on target, got x=${tightTag.props.x}`);

  // Wide full-bleed photo pushed in on either right or left half: short readable tags must be accepted.
  for (const [camAt, tagAt] of [["0.55,0.20,0.95,0.60", "0.71,0.46"], ["0.05,0.20,0.45,0.60", "0.25,0.46"]] as const) {
    const wide = await build(
      `@0\nimage photo asset=photo w=2048 h=1152 frame=fill\ncamera photo at=${camAt} frames=60\n@3 keep\ntag photo "gate" at=${tagAt}\n`,
      { ctx: docCtx, ...docPics },
    );
    assert.deepEqual(wide.problems, [], formatProblems(wide.problems));
  }

  // When a single unbreakable word genuinely cannot fit, the suggested character limit must be strictly shorter than it.
  const hugeWord = "x".repeat(60);
  const tooLong = await build(
    `@0\nimage photo asset=photo w=1200 h=1320 frame=fill\ncamera photo at=0.50,0.20,0.95,0.60 frames=60\n@3 keep\ntag photo "${hugeWord}" at=0.71,0.46\n`,
    { ctx: docCtx, ...docPics },
  );
  const msg = formatProblems(tooLong.problems);
  const m = /Shorten it to (\d+) characters or fewer/.exec(msg);
  assert.ok(m, msg);
  assert.ok(Number(m[1]) < hugeWord.length, `suggested ${m[1]} should be less than ${hugeWord.length}`);
  // A word shortened to the suggested limit must actually be accepted.
  const shortened = await build(
    `@0\nimage photo asset=photo w=1200 h=1320 frame=fill\ncamera photo at=0.50,0.20,0.95,0.60 frames=60\n@3 keep\ntag photo "${"x".repeat(Number(m[1]))}" at=0.71,0.46\n`,
    { ctx: docCtx, ...docPics },
  );
  assert.deepEqual(shortened.problems, [], formatProblems(shortened.problems));
});
