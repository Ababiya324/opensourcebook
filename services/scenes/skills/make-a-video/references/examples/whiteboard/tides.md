# Whiteboard slice: why the sea has two high tides a day

One video carried from its plan to its drawing, as one example among many. What is fixed: plan the video, plan every scene, then draw. What is free: everything else here (four scenes, one drawing, a program, this way of writing a plan). Your topic decides those.

## The video plan (`plan_video`)

<!-- video plan -->

| field | |
|---|---|
| `viewer` | Has watched the sea go in and out and has heard the Moon is behind it. No physics: has never thought of gravity as weaker with distance, and expects the Moon to pull water toward itself on every side. |
| `goal` | Can say why there are two high tides a day and not one, and where the second one comes from. |
| `path` | The whole video is one drawing seen from above the pole: the Earth as a circle, its water as a ring round it, the Moon above. It never moves or resizes, and each scene changes one thing in it. Scene 1 sets the puzzle before any cause. Scene 2 is the first, slow case: one pull, one bulge, watched forming over two full seconds. Scene 3 is the hard step and gets the same slowness for the second bulge, after three quick arrows that only compare. Scene 4 follows one beach round: the first quarter turn slowly, on the words, then the rest at twice the speed, since the viewer has seen one high and one low. The answer is written only at the very end. Terms: "high tide" is written in scene 2 under the bulge the viewer has just watched form; "low tide" appears in scene 4 when the water at the beach really is shallow; "bulge" is only spoken. No formula. |
| `leftOut` | The Sun's part, coastlines and sea floors, and why tides slip about 50 minutes a day. Each is true and each is a second idea; none is needed to see where the second bulge comes from. |
| `carries` | The drawing itself, in the same place at the same size. The red dot for one beach, from scene 1 to scene 4. The red pull arrow from scene 2, which comes back as three in scene 3. Blue is water and words about water; red is the beach and the pull; nothing else is colored. One line of words under the drawing, replaced each time, never stacked. |

**scenes:**
1. idea: the puzzle. The Moon passes overhead once a day, yet the sea rises twice. needs: nothing.
2. idea: the Moon pulls the water on its side into a bulge. needs: the drawing from 1. newTerms: high tide.
3. idea: the pull is weaker farther away, so the Earth is drawn away from the far water: a second bulge. needs: the bulge and the pull arrow from 2.
4. idea: the Earth turns under both bulges, so one beach meets two highs a day. needs: both bulges from 3, the dot from 1. newTerms: low tide.

<!-- end video plan -->

## The scene plans (`plan_scene`)

Each scene is sent as `opens`, its `steps`, then `chosen`, `turnedDown`, `pace` and `leaves`. A step's five parts are the five columns.

### Scene 1

<!-- scene plan 1 -->

**opens:** An empty board. The video opens on the drawing, with no title.

| # | say | show | where | move | why |
|---|---|---|---|---|---|
| 1 | "Stand on a beach for a day" | The Earth, an ink circle a little under half the frame's width, then a blue ring of water round it, the same thin depth all the way. | The Earth in the middle of the frame; the ring hugging its rim. | Each is drawn on in about a second, Earth first, then water. | Drawn in that order, the viewer sees which is which without labels. The view is from above the pole because scene 4 has to show the Earth turning, and that only reads from above. |
| 2 | "one beach" | A red dot about a tenth of the Earth's width. It is the only red thing on the board. | On the Earth's rim at the top. | Pops on. | This dot is the viewer's place in the picture for the rest of the video. |
| 3 | "the Moon passes over once" | The Moon, a small dark disc about a fifth of the Earth's width. | Above the Earth, straight over the dot, with a gap of about half its own width above the water. | Drawn on, and it stays there all video. | The Moon is "up", and the beach is directly under it, so "passes over" has a picture. |
| 4 | "but the sea comes up twice" | "2 high tides?" in large blue letters. | Under the drawing, centred. | Written on; then nothing moves for a second. | The puzzle comes before any cause, so the viewer knows what the next three scenes are for. |

**chosen:** The Earth seen from above the pole, as a circle with a ring of water.
**turnedDown:** A beach seen from the side with the water creeping up the sand. It shows a tide and hides the cause, and the video would have to change pictures to explain it.
**pace:** Steady through the drawing; slow at the end, where the question is held.
**leaves:** Earth, even ring, Moon above, red dot at the top, "2 high tides?" underneath.

<!-- end scene plan -->

### Scene 2

<!-- scene plan 2 -->

**opens:** Scene 1's board: Earth, an even ring of water, the Moon above, the red dot at the top, "2 high tides?" under the drawing.

| # | say | show | where | move | why |
|---|---|---|---|---|---|
| 1 | "the Moon pulls on the sea" | One red arrow, about a third of the Earth's width long. The "2 high tides?" line is wiped. | It starts in the water just above the dot and points up at the Moon. | Drawn on the word "pulls" in two thirds of a second, base first. | Base first, the eye follows it toward the Moon; the pull has a direction before it has an effect. |
| 2 | "the water on that side heaps up toward it" | The ring itself, changing shape: the water at the top becomes about four times as deep as at the sides. | The top of the ring, under the Moon. The sides and bottom stay as thin as they were. | It rises over two full seconds, and nothing else moves. | There is one place to look, and the bulge is watched forming, in place, on the thing it belongs to. |
| 3 | "that heap is a high tide" | The red dot, pulsing once, and "high tide" in blue. | The dot now sits under the deep water; the words go under the drawing, where "2 high tides?" was. | The dot pulses, then the words are written. | The words name the thing the viewer has just watched form, after it formed. |
| 4 | "so there should be one a day" | Nothing new. | The arrow, the bulge and the label stay where they are. | Everything holds to the end of the scene. | The scene ends on the half-answer, so the viewer feels the second tide is still missing. |

**chosen:** The ring itself swells on the Moon's side.
**turnedDown:** A separate picture of a bucket of water being pulled, which would be a second thing to learn and then map back onto the Earth.
**pace:** Slow all the way through. It is the first time the ring changes, and scene 3 depends on the viewer having watched it happen.
**leaves:** Earth, the ring bulged toward the Moon only, the Moon above. The arrow and "high tide" are cleared at the cut.

<!-- end scene plan -->

### Scene 3 (code below)

The second bulge is the step people get wrong: they expect the Moon to pull water toward it on both sides. So the cause is shown as three pulls of different strength, and the far bulge grows as slowly as the near one did.

<!-- scene plan 3 -->

**opens:** As scene 2 left it: Earth, ring bulged toward the Moon only, Moon above. No arrow, no words.

| # | say | show | where | move | why |
|---|---|---|---|---|---|
| 1 | "The Moon pulls on everything, but it pulls nearer things harder" | Nothing new. | The drawing as it stands. | It holds while the rule is said. | The rule is heard before it is shown, so the arrows that follow are read as its picture. |
| 2 | "The near water" | A red arrow, the longest of the three, about a third of the Earth's width. | It starts in the near bulge just above the Earth's rim, to the left of the centre line, and points up at the Moon. | Drawn in two thirds of a second, base first. | The arrow sits on the thing it pulls and lands on that thing's words; there is no legend to look away to. |
| 3 | "the Earth's centre" | A second arrow, about two thirds as long as the first. | From the middle of the Earth, pointing up. | Drawn the same way, at the same speed. | Same shape, shorter: the only difference to see is the length. |
| 4 | "the far water" | A third arrow, less than half as long as the first. | From the thin water under the Earth, to the right of the centre line, pointing up. | Drawn the same way. | The three lengths read as a staircase from top to bottom, which is "weaker with distance" at a glance. |
| 5 | "the Earth is drawn away from that far water" | The ring itself: its bottom becomes exactly as deep as its top. | The bottom of the ring, on the side away from the Moon. | It swells downward over two seconds; the arrows stay and nothing else moves. | The cause is still on screen while the effect happens, and it is given the same time the first bulge got. |
| 6 | "left behind" | Those two words, in blue, at label size. | Under the new bulge, centred. | Fade in. | The scene's one label. It says why this bulge is not a pull toward anything. |

**chosen:** Three arrows of different length on the three things pulled, then the far side of the ring swelling.
**turnedDown:** Writing the formula for how the pull falls with distance. Lengths can be compared at a glance; a formula is a second thing to learn.
**pace:** Fast on the arrows, which only compare; slow on the bulge.
**leaves:** Earth, the ring with both bulges, the Moon. The three arrows and "left behind" are cleared at the cut.

<!-- end scene plan -->

### Scene 4 (code below)

<!-- scene plan 4 -->

**opens:** Exactly where scene 3 left the drawing: the Earth, the ring with both bulges, the Moon. The three arrows and "left behind" are gone; their job is done and they would be in the way of the turning.

| # | say | show | where | move | why |
|---|---|---|---|---|---|
| 1 | "The two bulges stay lined up with the Moon" | Nothing new. | The drawing as it stands. | It holds. | The viewer is told the water stays put before anything turns, so the turning is read as the Earth's. |
| 2 | "Follow one beach" | A thin grey spoke, and the red dot from scene 1 at its end. | The spoke runs from the Earth's centre up to the rim; the dot sits on the rim under the near bulge. | The spoke is drawn, then the dot pops on. | The spoke is what makes turning visible on a plain circle. |
| 3 | "at high tide" | "high tide" in large blue letters. | Under the drawing, centred, in the place "left behind" had. | Fades in. | It names where the beach is before it moves. |
| 4 | "A quarter turn on, the water is shallow" | The dot and spoke, a quarter of the way round. The words underneath change to "low tide". | The dot arrives at the side of the Earth, where the ring is thin. | A quarter turn clockwise, easing in and out, arriving on the word "shallow". The words change partway there, when the water at the dot really is shallow. | The words are read off the water's depth at the dot, so word and picture cannot disagree. |
| 5 | "it rides into the second bulge" | The dot and spoke, half way round; the words go back to "high tide". | The dot arrives at the bottom, under the far bulge. | Another quarter turn at the same pace, arriving on "second". | One high, one low, a second high: the pattern is now complete once. |
| 6 | "The rest of the turn goes the same way" | The dot and spoke running the remaining half turn; the words change to "low tide" and back as it goes. | It ends where it started, under the near bulge. | After a hold of a few seconds while the high tide is named, the half turn runs in about the time one quarter took. | The viewer has seen the move; the repeat only confirms it. |
| 7 | "two high tides" | "one turn, two high tides", in the answer color. | Below everything else, centred. | Written on. | The only new writing in the scene, and it lands after the turn has shown it. |

**chosen:** Follow one beach round one turn, with the water staying put.
**turnedDown:** A chart of water height over a day with two humps, which shows the result and not the cause.
**pace:** The first quarter turn is slow and tied to the words; the last half turn runs at twice the speed.
**leaves:** The drawing with the dot back at the top, "high tide" under it and the answer line below. The end of the video.

<!-- end scene plan -->

## The drawing, for scenes 3 and 4 only

Code is shown for these two scenes in a row; scenes 1 and 2 were drawn the same way, from their plans. Both scenes carry the same program and run it under the same id, `sea`, so scene 4 opens on what scene 3 left.

Scene 3 narration: "The Moon pulls on everything, but it pulls nearer things harder. The near water feels the strongest pull, the Earth's centre a weaker one, and the far water the weakest of all. So the Earth is drawn away from that far water, and it is left behind as a second bulge."

```scene
program tide near=0 mid=0 weak=0 far=-1 left=0 mark=0 high=0 turn=0 low=0 second=0 rest=0 done=0 doc="Earth, its water and the Moon above it; the far bulge can grow, and a beach can ride one turn." proves="The far bulge grows as tall as the near one, and one turn carries a beach through two highs."
  // Angles are measured from the direction of the Moon, which is straight up.
  const cx = W * .5, cy = H * .5, R = H * .21, lift = H * .1, shallow = H * .03;
  const depth = (a, farAmt) => { const c = Math.cos(a); return shallow + lift * (c > 0 ? c * c : farAmt * c * c); };
  const spot = (a, r) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const water = (farAmt) => { const p = []; for (let i = 0; i < 72; i++) { const a = TAU * i / 72; p.push(...spot(a, R + depth(a, farAmt))); } return p; };
  const growing = args.far > T0;
  const sea = path("water", { points: water(growing ? 0 : 1), closed: 1, smooth: 1, stroke: "accent", strokeWidth: 16 });
  path("earth", { points: circle(cx, cy, R), closed: 1, stroke: "ink", strokeWidth: 10 });
  path("moon", { points: circle(cx, H * .06, H * .045), closed: 1, stroke: "ink", strokeWidth: 10, fill: "pencil" });
  const under = cy + R + shallow + lift + H * .07;
  if (args.near > 0) {
    // The same pull, drawn three times, each on its own words: longest on the near water, shortest on the far water.
    [[cx - R * .5, cy - R - H * .03, .14, args.near], [cx, cy, .1, args.mid], [cx + R * .5, cy + R + H * .1, .06, args.weak]].forEach(([x, y, len, when], i) => {
      const to = y - H * len;
      appear(path("pull" + i, { points: [x, y, x, to, x - 18, to + 24, x, to, x + 18, to + 24], stroke: "red", strokeWidth: 10 }), when, "draw", 20);
    });
  }
  if (growing) {
    anim(sea, "points", args.far, args.far + 60, (t) => water(smooth(t)));
    measure("farOverNear", args.far + 60, depth(Math.PI, 1) / depth(0, 1));
    appear(text("left", { text: "left behind", x: cx, y: under, size: 64, color: "accent", weight: 700, opacity: 0 }), args.left, "fade", 12);
  }
  if (args.turn > 0) {
    // One beach on the rim. Its angle is tied to the words: a quarter turn by `low`, half by `second`, a wait, then the other half twice as fast.
    const end = args.done, stops = [[args.turn, 0], [args.low, .25], [args.second, .5], [args.rest, .5], [end, 1]];
    const at = (f) => { for (let i = 1; i < stops.length; i++) if (f <= stops[i][0]) return TAU * lerp(stops[i - 1][1], stops[i][1], smooth(clamp((f - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]), 0, 1))); return TAU; };
    const spoke = path("spoke", { points: [cx, cy, cx, cy - R], stroke: "pencil", strokeWidth: 7 });
    const beach = path("beach", { points: circle(0, 0, 24), closed: 1, fill: "red", x: cx, y: cy - R });
    appear(spoke, args.mark, "draw", 14); appear(beach, args.mark + 10, "pop", 10);
    anim(beach, "x", args.turn, end, (_, f) => spot(at(f), R)[0]);
    anim(beach, "y", args.turn, end, (_, f) => spot(at(f), R)[1]);
    anim(spoke, "points", args.turn, end, (_, f) => [cx, cy, ...spot(at(f), R)]);
    // The words under the drawing are read off the water's real depth at the beach, never set by hand.
    const level = text("level", { text: "high tide", x: cx, y: under, size: 76, color: "accent", weight: 700, opacity: 0 });
    appear(level, args.high, "fade", 10);
    let highs = 0, was = true;
    for (let f = args.turn; f <= end; f++) {
      const high = depth(at(f), 1) > shallow + lift * .5;
      if (high !== was) { key(level, "text", f, high ? "high tide" : "low tide", "step"); if (high) highs++; was = high; }
    }
    measure("highs", end, highs);
  }
end
@0 carry
board b1 w=1 h=1
  run tide sea w=1040 h=1100 at=50,40 near=@12 mid=@19 weak=@26 far=@36 left=@45
```

Scene 4 narration: "The two bulges stay lined up with the Moon, while the Earth turns underneath them. Follow one beach. It starts in the first bulge, at high tide. A quarter turn on, the water is shallow: low tide. Then it rides into the second bulge, and the tide is high again. The rest of the turn goes the same way. One turn, one day, two high tides."

```scene
program tide near=0 mid=0 weak=0 far=-1 left=0 mark=0 high=0 turn=0 low=0 second=0 rest=0 done=0 doc="Earth, its water and the Moon above it; the far bulge can grow, and a beach can ride one turn." proves="The far bulge grows as tall as the near one, and one turn carries a beach through two highs."
  // Angles are measured from the direction of the Moon, which is straight up.
  const cx = W * .5, cy = H * .5, R = H * .21, lift = H * .1, shallow = H * .03;
  const depth = (a, farAmt) => { const c = Math.cos(a); return shallow + lift * (c > 0 ? c * c : farAmt * c * c); };
  const spot = (a, r) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const water = (farAmt) => { const p = []; for (let i = 0; i < 72; i++) { const a = TAU * i / 72; p.push(...spot(a, R + depth(a, farAmt))); } return p; };
  const growing = args.far > T0;
  const sea = path("water", { points: water(growing ? 0 : 1), closed: 1, smooth: 1, stroke: "accent", strokeWidth: 16 });
  path("earth", { points: circle(cx, cy, R), closed: 1, stroke: "ink", strokeWidth: 10 });
  path("moon", { points: circle(cx, H * .06, H * .045), closed: 1, stroke: "ink", strokeWidth: 10, fill: "pencil" });
  const under = cy + R + shallow + lift + H * .07;
  if (args.near > 0) {
    // The same pull, drawn three times, each on its own words: longest on the near water, shortest on the far water.
    [[cx - R * .5, cy - R - H * .03, .14, args.near], [cx, cy, .1, args.mid], [cx + R * .5, cy + R + H * .1, .06, args.weak]].forEach(([x, y, len, when], i) => {
      const to = y - H * len;
      appear(path("pull" + i, { points: [x, y, x, to, x - 18, to + 24, x, to, x + 18, to + 24], stroke: "red", strokeWidth: 10 }), when, "draw", 20);
    });
  }
  if (growing) {
    anim(sea, "points", args.far, args.far + 60, (t) => water(smooth(t)));
    measure("farOverNear", args.far + 60, depth(Math.PI, 1) / depth(0, 1));
    appear(text("left", { text: "left behind", x: cx, y: under, size: 64, color: "accent", weight: 700, opacity: 0 }), args.left, "fade", 12);
  }
  if (args.turn > 0) {
    // One beach on the rim. Its angle is tied to the words: a quarter turn by `low`, half by `second`, a wait, then the other half twice as fast.
    const end = args.done, stops = [[args.turn, 0], [args.low, .25], [args.second, .5], [args.rest, .5], [end, 1]];
    const at = (f) => { for (let i = 1; i < stops.length; i++) if (f <= stops[i][0]) return TAU * lerp(stops[i - 1][1], stops[i][1], smooth(clamp((f - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]), 0, 1))); return TAU; };
    const spoke = path("spoke", { points: [cx, cy, cx, cy - R], stroke: "pencil", strokeWidth: 7 });
    const beach = path("beach", { points: circle(0, 0, 24), closed: 1, fill: "red", x: cx, y: cy - R });
    appear(spoke, args.mark, "draw", 14); appear(beach, args.mark + 10, "pop", 10);
    anim(beach, "x", args.turn, end, (_, f) => spot(at(f), R)[0]);
    anim(beach, "y", args.turn, end, (_, f) => spot(at(f), R)[1]);
    anim(spoke, "points", args.turn, end, (_, f) => [cx, cy, ...spot(at(f), R)]);
    // The words under the drawing are read off the water's real depth at the beach, never set by hand.
    const level = text("level", { text: "high tide", x: cx, y: under, size: 76, color: "accent", weight: 700, opacity: 0 });
    appear(level, args.high, "fade", 10);
    let highs = 0, was = true;
    for (let f = args.turn; f <= end; f++) {
      const high = depth(at(f), 1) > shallow + lift * .5;
      if (high !== was) { key(level, "text", f, high ? "high tide" : "low tide", "step"); if (high) highs++; was = high; }
    }
    measure("highs", end, highs);
  }
end
@0 carry
board b1 w=1 h=1
  run tide sea w=1040 h=1100 at=50,40 mark=@15 high=@25 turn=@27 low=@34 second=@42 rest=@50 done=@58
@63 keep
text twice "one turn, two high tides" role=answer into=b1 at=50,83
```
