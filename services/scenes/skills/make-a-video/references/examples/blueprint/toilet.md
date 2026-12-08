# Blueprint slice: how a flush toilet empties itself and fills again

One video in this style, carried from its plan to its drawing: three scenes on a siphon toilet, with the code of the first two. What is fixed: the whole video is planned, then every scene, then each scene is drawn from its plan. What is free: the topic, the number of scenes, the cut, the program and the way these plans are worded. Your topic decides those.

## The whole-video plan (`plan_video`)

<!-- video plan -->

`viewer` · Uses a toilet every day and has seen the inside of a tank with the lid off, without knowing what the parts do. Knows water finds its own level and runs downhill. Has never seen the bent pipe hidden in the base, so thinks the flush is just the tank's water shoving the bowl's water out. Has not met "trap", "weir" or "siphon".

`goal` · Can say why the bowl always stands at the same height, why a cup of water does not flush it but a tank does, and why the flush stops on its own with a gurgle.

`path` · One section cut down the middle of the toilet, through every place water goes: the tank behind, the bowl in front, and the bent trap under the bowl, its top bend a little below the bowl's rim and its far leg dropping to the drain under the floor. The water is a real volume that the program moves frame by frame, so every level the viewer sees is computed, not posed. Scene 1 sets the rule the whole video turns on: the top of the bend fixes the level, and a small pour just spills over it. Scene 2 is the hard step and the longest: the same bend, a much faster pour, and the far leg runs full; the slowed clock lets the viewer see it fill. The term "siphon" arrives only once the pull is seen. Scene 3 is quick: the empty tank refills and the bowl is topped back up to the line, with the water left in the trap named as the seal. Terms in order: tank, bowl, trap, weir (1); siphon (2); float, fill valve, seal (3).

`leftOut` · The rim holes and jet that rinse the bowl, dual flush buttons, the vent pipe on the drain, and real volumes in litres. Each is true and none changes why the bowl empties; the jet in particular would put a second stream into the bowl and blur the one comparison scene 2 is built on, a slow pour against a fast one.

`carries` · One section all video, never redrawn, with the camera on the whole toilet except for one close look at the trap in scene 2. Cyan is water and only water. A light means "the voice is on this part now". A dashed line across the bowl marks the weir's height from scene 1 on and is the ruler every level is read against. Amber is never used: nothing here is a force.

`scenes`

- **Scene 1.** `idea` The top of the trap's bend sets how high the bowl stands; water poured in above it only spills over. `needs` nothing. `newTerms` tank, bowl, trap, weir.
- **Scene 2.** `idea` The tank pours in faster than the weir lets it out, the far leg runs full, and that falling column pulls the bowl down to the trap's mouth. `needs` the weir as the level and the cup's small spill from scene 1. `newTerms` siphon.
- **Scene 3.** `idea` The empty tank refills through a valve that its float closes, and a thin tube tops the bowl back up to the line, leaving water in the trap that keeps sewer air out. `needs` the empty tank, the low bowl and the line from scenes 1 and 2. `newTerms` float, fill valve, seal.

<!-- end video plan -->

## Every scene's plan (`plan_scene`)

Each scene was sent as `opens`, its `steps` (each with `say`, `show`, `where`, `move`, `why`), then `chosen`, `turnedDown`, `pace` and `leaves`. Here a step is a `say` line with its four other fields under it.

### Scene 1 (code below)

<!-- scene plan 1 -->

**opens:** An empty sheet; the first lines drawn are the toilet itself.

`say` "A toilet, cut down the middle"  
`show` The section's outlines: the bowl, a deep rounded cup drawn as a thick wall; the trap, one thick bent tube from the bowl's bottom curling back under it, up over a bend and down a far leg; the drain running under the floor; the tank, a tall box; inside it the fill valve, a thin upright tube with a small float, and the overflow tube; the flapper on the tank's outlet, the short pipe to the bowl, the handle and its chain; the floor slab.  
`where` The tank fills the upper left, the bowl sits in front of it to the lower right, the trap's bend sits under the tank, left of the bowl, and the floor runs the full width near the bottom, with the drain under it reaching the right edge.  
`move` Drawn part by part, the bowl and trap first, in a little over two seconds; the tube's inside fades in just after its walls.  
`why` Drawing the bowl and trap first puts the eye where the video happens; the tank and its small parts come in while the voice is still on the cut.

`say` "The tank sits behind, full and waiting"  
`show` The word TANK.  
`where` Right of the tank, in the space above the bowl.  
`move` Fades in on "tank" and stays to the end of the scene, like every name here.  
`why` Each part is named the moment the voice names it, on the part.

`say` "In front is the bowl"  
`show` The word BOWL.  
`where` Inside the bowl's empty upper half, right of centre.  
`move` Fades in on "bowl".  
`why` The bowl is still dry, so its empty top is the clear place to write.

`say` "and under the bowl a bent pipe, the trap"  
`show` The trap's whole tube lit, and the word TRAP.  
`where` The word left of the trap's far leg, under the tank.  
`move` Lit and named together on "trap".  
`why` The trap is the one part a viewer has never seen; lighting its whole length shows that the bend, the near leg and the far leg are one pipe.

`say` "Water stands in the bowl and in the trap, at one height on both sides"  
`show` Cyan water filling the tank, the lower part of the bowl, and the trap's near leg up to the same height as the bowl. The far leg stays empty.  
`where` Inside the parts, as they are.  
`move` All three fade in together on "Water", over half a second.  
`why` Bowl and near leg filling at one height is what water finding its own level looks like, which the viewer already trusts.

`say` "at one height"  
`show` A dashed line at the water's height, across the bowl and over the trap's near leg.  
`where` Through the water's top edge, from the trap's bend to past the bowl's right wall.  
`move` Fades in on "at".  
`why` The line is the ruler for the rest of the video; every level after this is read against it.

`say` "That height is set by the top of the bend"  
`show` The trap's top bend lit: a short thick mark on the inside of the tube at the bend's highest point.  
`where` At the top of the bend, left of the bowl; the dashed line runs exactly through it.  
`move` Lights on "top".  
`why` The line and the mark meet, and the viewer sees why the level is where it is.

`say` "the weir"  
`show` The word WEIR, and the mark lit again.  
`where` Left of the bend, above TRAP.  
`move` Fades in on "weir".  
`why` A new word for a thing already pointed at, so the word has one place to land.

`say` "Pour in a cup of water. The level rises above the line"  
`show` A cup over the bowl, tipping until it pours; a cyan stream from its lip to the water; the bowl's water rising clearly above the dashed line, and lit.  
`where` The cup above the bowl's right half, the stream falling straight down into the bowl.  
`move` The cup fades in and tips on "Pour", the stream runs for about a second and a half, the bowl's water lights on "rises".  
`why` The cup is small on purpose: the rise is plain against the line but not large.

`say` "and the extra spills over the weir and runs away"  
`show` A thin cyan thread down the trap's far leg, lit.  
`where` Down the far leg, from the bend to the floor.  
`move` Appears on "spills", only as thick as the trickle the program computes; it thins and goes as the bowl falls back.  
`why` The thread is drawn as thin as it is so scene 2 can show the difference: here the far leg never fills.

`say` "The far leg never fills, and the bowl settles back on the same line"  
`show` The dashed line lit, with the bowl's water back on it.  
`where` As they are.  
`move` Lights on "settles"; then every light lets go.  
`why` Ending on the line says the rule: whatever pours in, the bowl comes back to the weir.

**chosen:** One section through every water passage, with the water moved by volume so each level is the program's, not drawn by hand.
**turnedDown:** The full porcelain body cut and hatched, as a manufacturer's drawing would. It is truer to the object, but the trap would sit buried in hatching, and the trap is the subject.
**pace:** Brisk for the parts, about two seconds a name. Slower from "Water stands" to the weir, where the rule is made. The cup is quick, since it only confirms the rule.
**leaves:** The section with TANK, BOWL, TRAP and WEIR, the tank full, the bowl on the dashed line, the near leg filled to the same height, the far leg empty. No light. The four names go at the cut.

<!-- end scene plan -->

### Scene 2 (code below)

The hard scene. Its pace is the program's, not a guess: the flush runs on its real rules, and the program slows the clock until the far leg runs full on the word "full". The moment the pull breaks is then measured, and the narration is written to it.

<!-- scene plan 2 -->

**opens:** Scene 1's section without its names: full tank, bowl on the line, far leg empty.

`say` "Now push the handle, and watch it slowed down"  
`show` The handle lit, tipping down; the chain pulled up.  
`where` The handle on the tank's top right corner; the chain inside the tank down to the flapper.  
`move` Lit on "push"; it tips on "handle" and stays down while the tank empties.  
`why` The viewer is told the clock is slowed, so the slow rush that follows is not read as a slow toilet.

`say` "The flapper lifts, and the tank pours into the bowl"  
`show` The flapper swinging up off the tank's outlet, lit; then a thick cyan stream down the pipe into the bowl, lit; the tank's water falling and the float riding down with it.  
`where` The flapper on the tank floor, at the top of the pipe; the stream down the pipe and into the bowl's left side.  
`move` The flapper lights on "flapper"; the stream lights on "pours". The tank's level falls the whole time, from the program's volumes.  
`why` The stream is several times thicker than the cup's, and that difference is the scene.

`say` "The bowl rises far above the line, faster than the weir can let it out"  
`show` The bowl's water climbing well above the dashed line, and the line lit; then the weir lit.  
`where` As they are.  
`move` The line lights on "above"; the weir on "weir".  
`why` Lighting the line, then the weir, points at the two things whose gap makes the stream over the bend.

`say` "so the stream over the bend thickens, until the far leg runs full"  
`show` A close look at the trap: the thread down the far leg thickening frame by frame until it fills the tube, lit.  
`where` The camera moves in on the trap, with the bend and both legs in view.  
`move` The camera moves in over a second on "stream"; the thread lights; it widens with the program's volume and runs full on "full".  
`why` In scene 1 the same thread stayed thin. Moving in makes its thickening the only thing on screen.

`say` "That falling column pulls the rest of the water behind it"  
`show` The far leg and the near leg lit together.  
`where` As they are, still close.  
`move` Both light on "falling".  
`why` Lighting both legs as one shows that the trap is now one column of water, with the far leg's longer drop pulling it over the bend.

`say` "This pull is a siphon"  
`show` The word SIPHON.  
`where` Under the floor slab, beside the far leg.  
`move` Fades in on "siphon"; both legs stay lit.  
`why` The name arrives after the pull is seen, so it names something the viewer already has.

`say` "and it drains the bowl in a rush, down past the line"  
`show` The whole section again; the bowl's water dropping fast through the dashed line, the line lit.  
`where` The camera back on the whole toilet.  
`move` The camera pulls back over a second on "drains"; the line lights on "past".  
`why` The rush is seen against the same ruler as every other level.

`say` "to the mouth of the trap"  
`show` A short thick mark across the bowl's outlet, lit, with the water's surface reaching it.  
`where` At the bottom of the bowl, where the trap begins.  
`move` Lights on "mouth".  
`why` The bowl can only fall to the mouth: below it the near leg would let air in.

`say` "Air gets in, the pull breaks"  
`show` The far leg emptying; SIPHON gone.  
`where` As they are.  
`move` The program breaks the siphon when the bowl reaches the mouth, which falls on "Air"; the name goes with it.  
`why` The break is not timed by hand: it happens where the rules put it, and the voice was written to that moment.

`say` "and it ends with a gurgle"  
`show` The low water in the bowl wobbling.  
`where` The bowl's water surface, at the mouth.  
`move` A short up-and-down shake on "gurgle", four times.  
`why` The gurgle is the sound everyone knows; a small wobble ties it to the air getting in.

**chosen:** Run the same section and the same rules as scene 1, with a faster inflow, slowed so the far leg can be seen filling.
**turnedDown:** Arrows along the water's path through the trap. They would say where the water goes, which the viewer can already see; what is new is how full the far leg is, and only the water's own width shows that.
**pace:** The program's clock: slowed so the far leg runs full on "full", and the break left where it falls. The close look holds while the far leg fills. Nothing new is added after "siphon" except the mouth.
**leaves:** The section with the tank empty, the float down, the flapper back on its seat, the bowl low at the trap's mouth, the far leg empty, no names. No light; the camera on the whole toilet.

<!-- end scene plan -->

### Scene 3

<!-- scene plan 3 -->

**opens:** Scene 2's end: empty tank with the float at its bottom, the bowl low at the trap's mouth.

`say` "The float has dropped with the water"  
`show` The float lit, at the bottom of the tank.  
`where` On the fill valve's tube, low in the tank.  
`move` Lit on "float".  
`why` The float went down during the flush without comment; now it matters.

`say` "and that opens the fill valve"  
`show` The fill valve's tube lit, then a thin cyan jet from its top into the tank, and the words FILL VALVE.  
`where` The words left of the tank's lower half; the jet inside the tank.  
`move` Lit and named on "fill valve"; the jet starts with it.  
`why` A float and a valve are a pair; naming them one after the other shows they work together.

`say` "The tank fills, and the float rides up until it closes the valve"  
`show` The tank's water rising with the float on it; the jet stopping as the float reaches the top.  
`where` As they are.  
`move` The water rises over about three seconds; the jet stops when the float is back where scene 1 left it.  
`why` The scene's one long move, and it ends where it started, so the cycle is closed.

`say` "While it fills, a thin tube tops up the bowl"  
`show` A new thin tube, the refill tube, from the fill valve's top over into the overflow tube, with a thin cyan thread running down it; the bowl's water rising slowly.  
`where` A short arc inside the tank, from the valve top to the overflow's mouth.  
`move` The tube draws on in under a second on "thin tube"; the thread runs while the tank fills; the bowl rises behind it.  
`why` The refill tube is the only part drawn new in the video; it is small, so it gets its own moment.

`say` "back to the line, and no higher"  
`show` The bowl's water reaching the dashed line, and the line lit.  
`where` As they are.  
`move` Lights on "line"; the thread stops.  
`why` The rule from scene 1 again: whatever comes in, the bowl ends on the weir.

`say` "That water in the trap is the seal: it keeps the air of the drain out of the room"  
`show` The water in the near leg and at the bend lit, and the word SEAL beside it.  
`where` The word under the bowl, between the near leg and the far leg.  
`move` Lit on "seal"; the word fades in; then every light lets go and the full toilet holds.  
`why` The video ends on the water's second job, which the viewer has watched all along without knowing.

**chosen:** Same section and rules; one new part, the refill tube, drawn the moment it is needed.
**turnedDown:** Showing the fill valve's inside, a diaphragm and a lever. True, but a second mechanism to learn for one sentence's worth of idea: the float closes the valve.
**pace:** Quick: the viewer knows the parts, so each new name gets one sentence. The tank's rise is the only long move.
**leaves:** The toilet as scene 1 left it, tank full, bowl on the line, now with FILL VALVE and SEAL written on it. The end of the video.

<!-- end scene plan -->

## Two scenes in a row, as written

Only scenes 1 and 2 are shown as code; scene 3 was drawn the same way from its plan. Both scenes carry the same program and run it under the same id, `t`; scene 2 opens with `@0 carry` on what scene 1 left. A setting the program is given as `-1` does not happen in that scene.

Language used here: a `program` that moves water by volume and fits its own clock to the voice, `run`, `@0 carry`, `camera` on the program and on one of its parts, `light` on program parts, `tag ... side=` and `at=`, `drop` on a tag, and `do jiggle`.

Scene 1 narration: "A toilet, cut down the middle. The tank sits behind, full and waiting. In front is the bowl, and under the bowl a bent pipe, the trap. Water stands in the bowl and in the trap, at one height on both sides. That height is set by the top of the bend: the weir. Pour in a cup of water. The level rises above the line, and the extra spills over the weir and runs away. The far leg never fills, and the bowl settles back on the same line."

```scene
program loo draw=-1 water=-1 line=-1 pour=-1 flush=-1 full=-1 doc="A toilet cut down the middle: the tank, the bowl and the bent trap under it, with the water moved by volume. What pours in raises the bowl, what stands above the weir runs over it and down the far leg, and a far leg run full pulls the bowl down to the trap's mouth." proves="A cup never fills the far leg and the bowl ends on the weir's line; the tank's rush fills the far leg, and the pull then breaks with the bowl down at the trap's mouth."
  const k = Math.min(W / 1000, H / 1500), sheet = group("sheet", { x: (W - 1000 * k) / 2, y: (H - 1500 * k) / 2, scaleX: k, scaleY: k });
  const P = (id, props) => path(id, { parent: sheet, stroke: "ink", strokeWidth: 6, ...props });
  const spline = (pts, n) => { const out = []; for (let i = 0; i < pts.length - 1; i++) { const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]]; for (let j = 0; j < n; j++) { const t = j / n; out.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t))); } } out.push(pts.at(-1)); return out; };
  // The bowl's inside is half an ellipse. The trap is one bent tube; the inside of its top is the weir.
  const cx = 600, rim = 700, a = 250, b = 320, bottom = rim + b, r = 30, floor = 1240;
  const half = (y) => a * Math.sqrt(Math.max(0, 1 - ((y - rim) / b) ** 2));
  const trap = spline([[600, 1000], [590, 1075], [490, 1105], [380, 1065], [345, 965], [330, 900], [300, 885], [268, 915], [258, 1040], [258, floor]], 10);
  const drain = spline([[258, floor], [258, 1380], [310, 1440], [420, 1450], [980, 1450]], 8);
  const crest = trap.reduce((m, p, i) => (p[1] < trap[m][1] ? i : m), 0), weir = trap[crest][1] + r, mouth = bottom - 2 * r;
  const up = trap.slice(0, crest + 1), down = trap.slice(crest), dip = up.reduce((m, p, i) => (p[1] > up[m][1] ? i : m), 0);
  // The water held above each height, added up once in 2-unit slices; between two slices it is read in proportion.
  const n = Math.ceil((bottom - rim) / 2), held = [0];
  for (let i = n - 1; i >= 0; i--) held.unshift(held[0] + 4 * half(rim + 2 * i));
  const area = (L) => { const t = Math.min(n, (Math.max(L, rim) - rim) / 2), i = Math.floor(t); return i >= n ? 0 : held[i] - (t - i) * (held[i] - held[i + 1]); };
  const levelOf = (V) => { let lo = rim, hi = bottom; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (area(m) > V) lo = m; else hi = m; } return (lo + hi) / 2; };
  // The rules, one frame at a time: water above the weir runs over it at a rate set by how far above it stands, and drains
  // out of the far leg as it goes. Only a stream faster than that drain fills the far leg; once full, it pulls.
  const sim = (pace, last) => {
    let V = area(weir), D = 0, T = 200, primed = false, broke = false, filled = false;
    const out = [];
    for (let f = 0; f <= last; f++) {
      let pour = 0, tank = 0, run = 0;
      if (args.pour >= 0 && f >= args.pour && f < args.pour + 45) pour = 600;
      if (args.flush >= 0 && f >= args.flush && T < 500) { tank = 200 * Math.sqrt(540 - T) * pace; T += tank / 372; }
      const L = levelOf(V);
      if (primed) { run = 2500 * Math.sqrt((floor - L) / 100) * pace; if (L >= mouth) { primed = false; broke = f; } }
      else { run = L < weir ? 0.9 * (weir - L) ** 1.5 * pace : 0; D = broke ? D * 0.85 : D + run - 0.12 * pace * D; if (D >= 9000 && !broke) { primed = filled = f; D = 9000; } }
      V = Math.max(area(bottom - 2), V + pour + tank - run);
      out.push({ L: levelOf(V), D, T, full: primed !== false, pour, tank });
    }
    return { out, filled, broke };
  };
  // The voice sets the clock: the flush is slowed until the far leg runs full on its word. The rules stay as they are.
  const once = args.full > args.flush ? sim(1, args.flush + 600).filled : false;
  const pace = once ? (once - args.flush) / (args.full - args.flush) : 1;
  const { out: st, broke } = sim(pace, T1);
  const at = (f) => st[Math.max(0, Math.min(st.length - 1, Math.round(f)))];
  // Water first, so every outline is drawn over it.
  const tankWater = P("tankWater", { points: rect(126, 200, 368, 334), closed: 1, fill: "highlight", stroke: "none" });
  anim(tankWater, "points", T0, T1, (_, f) => rect(126, at(f).T, 368, 534 - at(f).T));
  const bowlShape = (L) => { const ys = Array.from({ length: 16 }, (_, i) => lerp(Math.max(L, rim), bottom, i / 15)); return [...ys.map((y) => [cx - half(y), y]), ...ys.reverse().map((y) => [cx + half(y), y])].flat(); };
  const bowlWater = P("bowlWater", { points: bowlShape(weir), closed: 1, fill: "highlight", stroke: "none" });
  anim(bowlWater, "points", T0, T1, (_, f) => bowlShape(at(f).L));
  const inflow = P("inflow", { points: [450, 540, 450, weir], stroke: "highlight", strokeWidth: 20, opacity: 0 });
  anim(inflow, "points", T0, T1, (_, f) => [450, 540, 450, Math.min(at(f).L, 956)]);
  anim(inflow, "strokeWidth", T0, T1, (_, f) => Math.min(34, at(f).tank / pace / 40));
  anim(inflow, "opacity", T0, T1, (_, f) => (at(f).tank > 0 ? 1 : 0));
  // The outlines, the bowl and trap first: then the tank with its fill valve and overflow, the pipe to the bowl, the floor.
  const lines = [
    P("bowl", { points: [...Array.from({ length: 41 }, (_, i) => [cx - a * Math.cos(Math.PI * i / 40), rim + b * Math.sin(Math.PI * i / 40)]), ...Array.from({ length: 41 }, (_, i) => [cx + (a + 34) * Math.cos(Math.PI * i / 40), rim + (b + 34) * Math.sin(Math.PI * i / 40)])].flat(), closed: 1, fill: "faint" }),
    P("trapWall", { points: trap.flat(), strokeWidth: 2 * r + 12 }),
    P("drain", { points: drain.flat(), strokeWidth: 2 * r + 12 }),
    P("tank", { points: [120, 120, 500, 120, 500, 540, 120, 540], closed: 1, strokeWidth: 8 }),
    P("overflow", { points: [400, 540, 400, 170, 424, 170, 424, 540] }),
    P("valve", { points: [160, 540, 160, 160, 180, 160, 180, 540] }),
    P("pipe", { points: [430, 540, 430, 700, 470, 700, 470, 540] }),
    P("floor", { points: rect(20, floor, 200, 50), closed: 1, fill: "faint", strokeWidth: 6 }),
    P("floorOn", { points: rect(296, floor, 684, 50), closed: 1, fill: "faint", strokeWidth: 6 }),
  ];
  const bore = P("trapBore", { points: [...trap, ...drain].flat(), stroke: "paper", strokeWidth: 2 * r - 4 });
  const near = P("nearWater", { points: up.flat(), stroke: "highlight", strokeWidth: 2 * r - 4 });
  anim(near, "points", T0, T1, (_, f) => (at(f).full ? up : up.filter((p, i) => i <= dip || p[1] >= at(f).L)).flat());
  const far = P("farWater", { points: down.flat(), stroke: "highlight", strokeWidth: 0, opacity: 0 });
  anim(far, "opacity", T0, T1, (_, f) => (at(f).full || at(f).D > 60 ? 1 : 0));
  anim(far, "strokeWidth", T0, T1, (_, f) => (at(f).full ? 2 * r - 4 : Math.max(10, (2 * r - 4) * Math.min(1, at(f).D / 9000))));
  const marks = [P("mouth", { points: [565, 1000, 635, 1000], stroke: "ink", strokeWidth: 8 }),
    P("weir", { points: trap.slice(crest - 5, crest + 6).flatMap(([x, y]) => [x, y + r]), stroke: "ink", strokeWidth: 8 })];
  const float = P("float", { points: rect(146, 186, 48, 28), closed: 1, fill: "paper" });
  anim(float, "y", T0, T1, (_, f) => at(f).T - 200);
  const lift = (f) => (args.flush >= 0 && f >= args.flush && at(f).T < 500 ? 1 : 0);
  const flapper = P("flapper", { points: [0, 0, 6, -18, 25, -26, 44, -18, 50, 0], closed: 1, fill: "ink", x: 425, y: 540 });
  anim(flapper, "rotate", T0, T1, (_, f) => -65 * lift(f));
  const handle = P("handle", { points: [-40, 0, 0, 0, 60, -22], x: 500, y: 175, strokeWidth: 10 });
  anim(handle, "rotate", T0, T1, (_, f) => 18 * lift(f));
  const chain = P("chain", { points: [460, 182, 468, 522], strokeWidth: 3 });
  anim(chain, "points", T0, T1, (_, f) => (lift(f) ? [462, 163, 448, 490] : [460, 182, 468, 522]));
  if (args.draw >= 0) {
    [...lines, ...marks, float, flapper, handle, chain].forEach((p, i) => appear(p, args.draw + i * 4, "draw", 14));
    appear(bore, args.draw + 20, "fade", 10);
  }
  if (args.water >= 0) for (const w of [tankWater, bowlWater, near]) appear(w, args.water, "fade", 14);
  // One dashed line across the bowl and the near leg at the weir's height, to measure every level against.
  const dash = group("level", { parent: sheet });
  for (let x = 300; x < 900; x += 40) path("level" + x, { parent: dash, points: [x, weir, x + 22, weir], stroke: "pale", strokeWidth: 4 });
  if (args.line >= 0) appear(dash, args.line, "fade", 12);
  // A cup tipped over the bowl, and its stream.
  if (args.pour >= 0) {
    // The cup turns about its lip, so the stream always leaves from the same point.
    const cup = group("cup", { parent: sheet, x: 690, y: 600, opacity: 0 });
    path("cupBody", { parent: cup, points: [0, 0, 80, 0, 70, 100, 10, 100], closed: 1, stroke: "ink", strokeWidth: 6 });
    path("cupHandle", { parent: cup, points: [76, 25, 108, 30, 104, 70, 72, 72], stroke: "ink", strokeWidth: 6 });
    key(cup, "opacity", args.pour - 20, 0); key(cup, "opacity", args.pour - 10, 1); key(cup, "rotate", args.pour - 8, 0); key(cup, "rotate", args.pour, -105, "smooth");
    key(cup, "opacity", args.pour + 40, 1); key(cup, "opacity", args.pour + 52, 0);
    const stream = P("stream", { points: [690, 600, 690, weir], stroke: "highlight", strokeWidth: 14, opacity: 0 });
    anim(stream, "opacity", T0, T1, (_, f) => (at(f).pour ? 1 : 0));
    anim(stream, "points", T0, T1, (_, f) => [690, 600, 690, at(f).L]);
  }
  measure("farLegMost", T1, Math.max(...st.map((s) => s.D)) / 9000);
  measure("bowlAboveWeir", T1, weir - Math.min(...st.map((s) => s.L)));
  measure("weir", T0, weir); measure("mouth", T0, mouth); measure("bowlEnd", T1, at(T1).L);
  if (broke) measure("pullBreaks", broke, broke);
end
@0
run loo t w=1000 h=1500 draw=@0 water=@27 line=@36 pour=@59
camera t
@7 keep
tag t.tank "TANK" side=right size=50
@17 keep
tag t.bowl "BOWL" at=0.62,0.2 size=50
@26 keep
tag t.trapWall "TRAP" side=left size=50
light t.trapWall
@48 keep
light t.weir
@53 keep
tag t.weir "WEIR" side=left size=50
light t.weir
@62 keep
light t.bowlWater
@69 keep
light t.farWater
@84 keep
light t.level
@89 keep
```

Scene 2 narration: "Now push the handle, and watch it slowed down. The flapper lifts, and the tank pours into the bowl. The bowl rises far above the line, faster than the weir can let it out, so the stream over the bend thickens, until the far leg runs full. That falling column pulls the rest of the water behind it. This pull is a siphon, and it drains the bowl in a rush, down past the line, to the mouth of the trap. Air gets in, the pull breaks, and it ends with a gurgle."

```scene
program loo draw=-1 water=-1 line=-1 pour=-1 flush=-1 full=-1 doc="A toilet cut down the middle: the tank, the bowl and the bent trap under it, with the water moved by volume. What pours in raises the bowl, what stands above the weir runs over it and down the far leg, and a far leg run full pulls the bowl down to the trap's mouth." proves="A cup never fills the far leg and the bowl ends on the weir's line; the tank's rush fills the far leg, and the pull then breaks with the bowl down at the trap's mouth."
  const k = Math.min(W / 1000, H / 1500), sheet = group("sheet", { x: (W - 1000 * k) / 2, y: (H - 1500 * k) / 2, scaleX: k, scaleY: k });
  const P = (id, props) => path(id, { parent: sheet, stroke: "ink", strokeWidth: 6, ...props });
  const spline = (pts, n) => { const out = []; for (let i = 0; i < pts.length - 1; i++) { const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]]; for (let j = 0; j < n; j++) { const t = j / n; out.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t))); } } out.push(pts.at(-1)); return out; };
  // The bowl's inside is half an ellipse. The trap is one bent tube; the inside of its top is the weir.
  const cx = 600, rim = 700, a = 250, b = 320, bottom = rim + b, r = 30, floor = 1240;
  const half = (y) => a * Math.sqrt(Math.max(0, 1 - ((y - rim) / b) ** 2));
  const trap = spline([[600, 1000], [590, 1075], [490, 1105], [380, 1065], [345, 965], [330, 900], [300, 885], [268, 915], [258, 1040], [258, floor]], 10);
  const drain = spline([[258, floor], [258, 1380], [310, 1440], [420, 1450], [980, 1450]], 8);
  const crest = trap.reduce((m, p, i) => (p[1] < trap[m][1] ? i : m), 0), weir = trap[crest][1] + r, mouth = bottom - 2 * r;
  const up = trap.slice(0, crest + 1), down = trap.slice(crest), dip = up.reduce((m, p, i) => (p[1] > up[m][1] ? i : m), 0);
  // The water held above each height, added up once in 2-unit slices; between two slices it is read in proportion.
  const n = Math.ceil((bottom - rim) / 2), held = [0];
  for (let i = n - 1; i >= 0; i--) held.unshift(held[0] + 4 * half(rim + 2 * i));
  const area = (L) => { const t = Math.min(n, (Math.max(L, rim) - rim) / 2), i = Math.floor(t); return i >= n ? 0 : held[i] - (t - i) * (held[i] - held[i + 1]); };
  const levelOf = (V) => { let lo = rim, hi = bottom; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (area(m) > V) lo = m; else hi = m; } return (lo + hi) / 2; };
  // The rules, one frame at a time: water above the weir runs over it at a rate set by how far above it stands, and drains
  // out of the far leg as it goes. Only a stream faster than that drain fills the far leg; once full, it pulls.
  const sim = (pace, last) => {
    let V = area(weir), D = 0, T = 200, primed = false, broke = false, filled = false;
    const out = [];
    for (let f = 0; f <= last; f++) {
      let pour = 0, tank = 0, run = 0;
      if (args.pour >= 0 && f >= args.pour && f < args.pour + 45) pour = 600;
      if (args.flush >= 0 && f >= args.flush && T < 500) { tank = 200 * Math.sqrt(540 - T) * pace; T += tank / 372; }
      const L = levelOf(V);
      if (primed) { run = 2500 * Math.sqrt((floor - L) / 100) * pace; if (L >= mouth) { primed = false; broke = f; } }
      else { run = L < weir ? 0.9 * (weir - L) ** 1.5 * pace : 0; D = broke ? D * 0.85 : D + run - 0.12 * pace * D; if (D >= 9000 && !broke) { primed = filled = f; D = 9000; } }
      V = Math.max(area(bottom - 2), V + pour + tank - run);
      out.push({ L: levelOf(V), D, T, full: primed !== false, pour, tank });
    }
    return { out, filled, broke };
  };
  // The voice sets the clock: the flush is slowed until the far leg runs full on its word. The rules stay as they are.
  const once = args.full > args.flush ? sim(1, args.flush + 600).filled : false;
  const pace = once ? (once - args.flush) / (args.full - args.flush) : 1;
  const { out: st, broke } = sim(pace, T1);
  const at = (f) => st[Math.max(0, Math.min(st.length - 1, Math.round(f)))];
  // Water first, so every outline is drawn over it.
  const tankWater = P("tankWater", { points: rect(126, 200, 368, 334), closed: 1, fill: "highlight", stroke: "none" });
  anim(tankWater, "points", T0, T1, (_, f) => rect(126, at(f).T, 368, 534 - at(f).T));
  const bowlShape = (L) => { const ys = Array.from({ length: 16 }, (_, i) => lerp(Math.max(L, rim), bottom, i / 15)); return [...ys.map((y) => [cx - half(y), y]), ...ys.reverse().map((y) => [cx + half(y), y])].flat(); };
  const bowlWater = P("bowlWater", { points: bowlShape(weir), closed: 1, fill: "highlight", stroke: "none" });
  anim(bowlWater, "points", T0, T1, (_, f) => bowlShape(at(f).L));
  const inflow = P("inflow", { points: [450, 540, 450, weir], stroke: "highlight", strokeWidth: 20, opacity: 0 });
  anim(inflow, "points", T0, T1, (_, f) => [450, 540, 450, Math.min(at(f).L, 956)]);
  anim(inflow, "strokeWidth", T0, T1, (_, f) => Math.min(34, at(f).tank / pace / 40));
  anim(inflow, "opacity", T0, T1, (_, f) => (at(f).tank > 0 ? 1 : 0));
  // The outlines, the bowl and trap first: then the tank with its fill valve and overflow, the pipe to the bowl, the floor.
  const lines = [
    P("bowl", { points: [...Array.from({ length: 41 }, (_, i) => [cx - a * Math.cos(Math.PI * i / 40), rim + b * Math.sin(Math.PI * i / 40)]), ...Array.from({ length: 41 }, (_, i) => [cx + (a + 34) * Math.cos(Math.PI * i / 40), rim + (b + 34) * Math.sin(Math.PI * i / 40)])].flat(), closed: 1, fill: "faint" }),
    P("trapWall", { points: trap.flat(), strokeWidth: 2 * r + 12 }),
    P("drain", { points: drain.flat(), strokeWidth: 2 * r + 12 }),
    P("tank", { points: [120, 120, 500, 120, 500, 540, 120, 540], closed: 1, strokeWidth: 8 }),
    P("overflow", { points: [400, 540, 400, 170, 424, 170, 424, 540] }),
    P("valve", { points: [160, 540, 160, 160, 180, 160, 180, 540] }),
    P("pipe", { points: [430, 540, 430, 700, 470, 700, 470, 540] }),
    P("floor", { points: rect(20, floor, 200, 50), closed: 1, fill: "faint", strokeWidth: 6 }),
    P("floorOn", { points: rect(296, floor, 684, 50), closed: 1, fill: "faint", strokeWidth: 6 }),
  ];
  const bore = P("trapBore", { points: [...trap, ...drain].flat(), stroke: "paper", strokeWidth: 2 * r - 4 });
  const near = P("nearWater", { points: up.flat(), stroke: "highlight", strokeWidth: 2 * r - 4 });
  anim(near, "points", T0, T1, (_, f) => (at(f).full ? up : up.filter((p, i) => i <= dip || p[1] >= at(f).L)).flat());
  const far = P("farWater", { points: down.flat(), stroke: "highlight", strokeWidth: 0, opacity: 0 });
  anim(far, "opacity", T0, T1, (_, f) => (at(f).full || at(f).D > 60 ? 1 : 0));
  anim(far, "strokeWidth", T0, T1, (_, f) => (at(f).full ? 2 * r - 4 : Math.max(10, (2 * r - 4) * Math.min(1, at(f).D / 9000))));
  const marks = [P("mouth", { points: [565, 1000, 635, 1000], stroke: "ink", strokeWidth: 8 }),
    P("weir", { points: trap.slice(crest - 5, crest + 6).flatMap(([x, y]) => [x, y + r]), stroke: "ink", strokeWidth: 8 })];
  const float = P("float", { points: rect(146, 186, 48, 28), closed: 1, fill: "paper" });
  anim(float, "y", T0, T1, (_, f) => at(f).T - 200);
  const lift = (f) => (args.flush >= 0 && f >= args.flush && at(f).T < 500 ? 1 : 0);
  const flapper = P("flapper", { points: [0, 0, 6, -18, 25, -26, 44, -18, 50, 0], closed: 1, fill: "ink", x: 425, y: 540 });
  anim(flapper, "rotate", T0, T1, (_, f) => -65 * lift(f));
  const handle = P("handle", { points: [-40, 0, 0, 0, 60, -22], x: 500, y: 175, strokeWidth: 10 });
  anim(handle, "rotate", T0, T1, (_, f) => 18 * lift(f));
  const chain = P("chain", { points: [460, 182, 468, 522], strokeWidth: 3 });
  anim(chain, "points", T0, T1, (_, f) => (lift(f) ? [462, 163, 448, 490] : [460, 182, 468, 522]));
  if (args.draw >= 0) {
    [...lines, ...marks, float, flapper, handle, chain].forEach((p, i) => appear(p, args.draw + i * 4, "draw", 14));
    appear(bore, args.draw + 20, "fade", 10);
  }
  if (args.water >= 0) for (const w of [tankWater, bowlWater, near]) appear(w, args.water, "fade", 14);
  // One dashed line across the bowl and the near leg at the weir's height, to measure every level against.
  const dash = group("level", { parent: sheet });
  for (let x = 300; x < 900; x += 40) path("level" + x, { parent: dash, points: [x, weir, x + 22, weir], stroke: "pale", strokeWidth: 4 });
  if (args.line >= 0) appear(dash, args.line, "fade", 12);
  // A cup tipped over the bowl, and its stream.
  if (args.pour >= 0) {
    // The cup turns about its lip, so the stream always leaves from the same point.
    const cup = group("cup", { parent: sheet, x: 690, y: 600, opacity: 0 });
    path("cupBody", { parent: cup, points: [0, 0, 80, 0, 70, 100, 10, 100], closed: 1, stroke: "ink", strokeWidth: 6 });
    path("cupHandle", { parent: cup, points: [76, 25, 108, 30, 104, 70, 72, 72], stroke: "ink", strokeWidth: 6 });
    key(cup, "opacity", args.pour - 20, 0); key(cup, "opacity", args.pour - 10, 1); key(cup, "rotate", args.pour - 8, 0); key(cup, "rotate", args.pour, -105, "smooth");
    key(cup, "opacity", args.pour + 40, 1); key(cup, "opacity", args.pour + 52, 0);
    const stream = P("stream", { points: [690, 600, 690, weir], stroke: "highlight", strokeWidth: 14, opacity: 0 });
    anim(stream, "opacity", T0, T1, (_, f) => (at(f).pour ? 1 : 0));
    anim(stream, "points", T0, T1, (_, f) => [690, 600, 690, at(f).L]);
  }
  measure("farLegMost", T1, Math.max(...st.map((s) => s.D)) / 9000);
  measure("bowlAboveWeir", T1, weir - Math.min(...st.map((s) => s.L)));
  measure("weir", T0, weir); measure("mouth", T0, mouth); measure("bowlEnd", T1, at(T1).L);
  if (broke) measure("pullBreaks", broke, broke);
end
@0 carry
run loo t w=1000 h=1500 flush=@3 full=@46
camera t zoom=1.17
@1 keep
light t.handle
@10 keep
light t.flapper
@15 keep
light t.inflow
@23 keep
light t.level
@29 keep
light t.weir
@36 keep
camera t.trapWall zoom=0.62 frames=30 ease=smooth
light t.farWater
@48 keep
light t.farWater t.nearWater
@62 keep
tag t.nearWater "SIPHON" side=bottom size=50
light t.farWater t.nearWater
@65 keep
camera t zoom=1.17 frames=30 ease=smooth
@72 keep
light t.level
@77 keep
light t.mouth
@81 keep
drop tag.t.nearWater
@92 keep
do jiggle t.bowlWater prop=y size=6 cycles=4
```

Scene 2 does not set its own timing by hand: the program slows the flush until the far leg runs full on its word, and the measured break is where the narration puts "Air".
