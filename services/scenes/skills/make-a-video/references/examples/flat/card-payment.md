# A card payment, from the tap to the café's bank (flat)

Three scenes on one map that is built once and then only travelled: the plan of the whole video, the plan of each scene, and the drawing of the first two, from the opening tap.

It is one example among many, on a subject unrelated to yours. Keep the order of work: the whole video planned, each scene planned in steps, then drawn from those steps. Everything else is this video's own choice and should be yours next time: the number of scenes, the map, the colors, the ids, the wording of the plans.

## The video plan

<!-- video plan -->

- `viewer`: Pays by tapping a card or a phone most days and thinks of the tap as the moment the money goes from them to the shop. Knows a bank keeps their account. Does not know the shop has a bank of its own, has never heard of a card network, and has never noticed that "approved" and "paid" happen on different days.
- `goal`: Can say what happens in the two seconds after a tap (a question goes out, a yes comes back, and four euros of their account are put on hold) and what happens later (the money itself moves, that night, and reaches the café's bank a day later, a few cents short).
- `path`: One €4.00 coffee followed from the tap to the café's account, on one map that is built once and never rearranged: the reader and the card at the bottom, the café's bank on the left, your bank on the right, the card network at the top, three wires between them. Scene 1 builds the map in the order the question reaches each place, so every place arrives at the moment something reaches it; it is the slow first trip, and the viewer learns the route from it. Scene 2 sends the answer back along the same wires in under half the time, because the route is known, and spends its time on the one new thing, the hold at your bank. Scene 3 is the turn of the video: the money moves for the first time, along the same wires but the other way, and it never goes near the reader. What travels carries the difference between a message and money: words in scenes 1 and 2 ("€4.00?", then "yes"), the held €4.00 itself in scene 3. Terms in the order they arrive: "card network" in scene 1 as it appears; "on hold" in scene 2, under the yellow band; "fee" and "settlement" in scene 3, each on the moment it happens.
- `leftOut`: PINs and contactless limits, card numbers and how the network reads them, fraud checks, refunds, the payment company many shops use, and how the fee is shared out between the banks and the network. Each is real; none changes the two trips, and each would add a place or a wire to a map the viewer has just learned.
- `carries`: The map never moves or changes size, and a wire stays drawn once it appears. Vermilion words are the only things that travel until scene 3; a place that is lit takes a vermilion outline, and words wait clear of it. A yellow band means money set aside: the band under €4.00 from scene 2 is still under it when it travels in scene 3. The reader's screen always shows what the café sees.
- `scenes`:
  1. `idea`: a tap sends a question, not money, through the café's bank and the card network to your bank. `needs`: nothing. `newTerms`: card network.
  2. `idea`: your bank says yes and holds four euros; the yes comes back the same way in about two seconds, and no money has moved. `needs`: the map, and the question waiting at your bank, from scene 1. `newTerms`: on hold.
  3. `idea`: that night the held money really moves, from your bank through the network to the café's bank, and arrives a day later, less the café's fee. `needs`: the map, the wires and the held €4.00 on its band from scene 2. `newTerms`: fee, settlement.

<!-- end video plan -->

## The scene plans

Each was sent to `plan_scene` as `opens`, `steps`, `chosen`, `turnedDown`, `pace` and `leaves`. Every step names the words it starts on, what is shown, where, how it moves, and why.

### Scene 1 (code below)

<!-- scene plan 1 -->

**opens:** The first frame is the reader and the card, close: the video opens on the act the viewer knows, with no title and nothing named yet.

**Step 1.** say: "You tap your card"
show: The café's reader, a navy body a little taller than it is wide, a pale screen across its top reading "€4.00", six grey keys under the screen; below it a vermilion card with a yellow chip near its left end.
where: The reader in the middle, the card just under it with a gap a little narrower than the card is tall. The camera is in close, so the two fill the lower two thirds of the frame; the space above is empty and stays so for now.
move: Both are there on the first frame. On "tap" the card springs up until its top edge meets the reader's base, then drops back to its place half a second later.
why: The viewer recognises their own gesture before anything new is asked of them. Every place the money will pass through is still off screen, so nothing competes with the tap.

**Step 2.** say: "it asks for four euros"
show: The "€4.00" on the screen swells once.
where: On the screen.
move: A quick grow and settle.
why: The amount is already the reader's own words; pointing at it is enough.

**Step 3.** say: "That money does not move yet"
show: The card pulses once, in place. Nothing leaves it.
where: Under the reader.
move: A small pulse, then a second of stillness.
why: The viewer half expects coins to fly from the card. The picture declines, on the very words that say so.

**Step 4.** say: "The reader only sends a question"
show: "€4.00?" in bold vermilion.
where: Just above the reader's top edge, centred on it.
move: Pops on.
why: The question is drawn as words because it is words, a message; money will look different when it finally travels in scene 3.

**Step 5.** say: "The question goes first"
show: Nothing new; the camera pulls back to the whole frame.
where: The reader and card end up in the lower half, with the empty upper half now in view.
move: Over two thirds of a second, then still.
why: Room opens where the route is about to be drawn, before anything is drawn in it.

**Step 6.** say: "to the café's bank"
show: The café's bank: a pale triangular roof over three columns on a base, drawn in navy outline, about as wide as the card; "café's bank" under it. A slate wire from the reader's top left corner to the bank's base. The question slides a third of the way along the wire and waits.
where: The bank in the upper left, its base a little above the reader's top. The wire is short and nearly upright; the label sits left of where the wire meets the base, so the waiting question never touches it.
move: The bank pops on and the wire draws itself from the reader upward; the question starts once the wire is complete and slides for two thirds of a second.
why: The place appears at the moment the question reaches it, so the viewer never holds an empty name.

**Step 7.** say: "then on to the card network"
show: A teal disc at the top centre with "card network" beside it on the right; a wire from the café's bank's roof up to it. The question jumps to the new wire and travels three quarters of the way.
where: The disc at the top, centred above the reader; the wire runs diagonally from the left roof's peak to the disc's lower left.
move: As step 6.
why: The same move as step 6, so the viewer reads it at once, on a new wire.

**Step 8.** say: "which knows whose card it is"
show: The card's chip pulses.
where: Down on the card.
move: A pulse.
why: The network's whole job is to read the card and know which bank issued it. Lighting the chip links the new place to the card without a sentence on screen.

**Step 9.** say: "and then to your bank"
show: Your bank, the same building on the right, mirroring the café's, "your bank" under it, and a wire to it from the network. The question travels a little over half the way and waits on the wire, clear of the roof.
where: Upper right, at the same height as the café's bank.
move: As step 6.
why: The two banks look alike on purpose: both are just banks. Only their places on the map, and their names, tell them apart.

**Step 10.** say: "the only one that can say yes"
show: Your bank is lit: its outline turns vermilion.
where: In place.
move: It takes the light color and holds to the end of the scene.
why: The one place that decides is singled out as the scene ends, ready for scene 2 to start there.

**chosen:** Build one map in the order the question reaches each place.
**turnedDown:** Four labelled boxes in a row, "merchant", "acquirer", "network", "issuer". It names the parties in trade words, and four identical boxes hide which bank is the viewer's own.
**pace:** Slow from start to end, ten changes in about twenty-seven seconds: this is the trip the route is learned from. Each wire gets its own phrase.
**leaves:** The whole map with its three wires; "€4.00?" waiting near your bank's roof; your bank lit; the reader still showing "€4.00".

<!-- end scene plan -->

### Scene 2 (code below)

<!-- scene plan 2 -->

**opens:** Scene 1's last frame carried over: the whole map, three wires, "€4.00?" near your bank's roof, the reader showing "€4.00". The camera stays still for the whole scene.

**Step 1.** say: "Your bank checks your account"
show: Your bank is lit.
where: In place.
move: Holds through the sentence.
why: The scene starts where the last one stopped, so the viewer is not asked to find anything.

**Step 2.** say: "fifty euros"
show: "€50.00", bold, navy.
where: Under "your bank", centred under the building, in the space to the right of the reader.
move: Fades in.
why: The account is a number in the bank, which is what it really is.

**Step 3.** say: "the answer is yes"
show: The waiting "€4.00?" turns into "yes".
where: In place near your bank's roof.
move: The old words lift away and the new word rises in where they were.
why: The same message, answered; it keeps its place and color, so it is read as the reply to the question.

**Step 4.** say: "four of those euros are put on hold"
show: "€4.00" under "€50.00"; a yellow band sweeps in under it from left to right; "on hold" in slate under the band.
where: The three lines stacked under your bank, all centred on it.
move: "€4.00" pops on; the band sweeps across in under half a second; "on hold" fades in after.
why: The held part sits under the balance it belongs to, so it is plainly still in your bank. Yellow means set aside; its first use in the video.

**Step 5.** say: "They are still yours"
show: "€4.00" pulses.
where: On its band.
move: A pulse, then a second of stillness.
why: This is the fact viewers find surprising; the stillness gives it room.

**Step 6.** say: "The yes goes back the same way"
show: "yes" travels back down the wire from your bank toward the network.
where: Along the same wire, the other way.
move: Two thirds of a second, without stopping.
why: The route is known, so the trip back is quick.

**Step 7.** say: "the network, the café's bank, the reader"
show: "yes" running the other two wires.
where: Down the left wire to the café's bank, then the short wire to the reader.
move: Two quick runs, each a little faster than the last, each starting on the word naming where it goes.
why: The words call the stops one by one, so the picture keeps up with them; it is half the time scene 1 took for the same route.

**Step 8.** say: "and the reader beeps"
show: "yes" disappears into the reader; the screen's "€4.00" changes in place to "PAID"; the reader squashes once.
where: On the reader.
move: All three on "beeps", in about half a second.
why: "PAID" is what the café's screen says, and the scene is about to show that it is not yet true.

**Step 9.** say: "not one cent has moved"
show: Your bank lit again, the held "€4.00" still on its yellow band under it.
where: In place.
move: It holds to the end.
why: The screen says PAID, and the money is visibly still at your bank: the gap between the two is the idea scene 3 resolves.

**chosen:** Show the hold as part of the balance, set apart at your bank, so "approved" and "money moved" are plainly two different things.
**turnedDown:** A large green tick with "APPROVED" filling the frame. It is what the café sees, and it hides where the four euros are, which is the whole point of the scene.
**pace:** Slow through the hold, steps 2 to 5; the trip back runs at about twice scene 1's speed with no waits; the last sentence holds still.
**leaves:** The map, "€50.00", "€4.00" on its yellow band with "on hold", "PAID" on the reader. "yes" is gone.

<!-- end scene plan -->

### Scene 3

The one scene in which money moves. It reuses every wire, so the time goes on the money, the fee and the day it arrives.

<!-- scene plan 3 -->

**opens:** As scene 2 left it: the map, "€50.00" with "€4.00" on its yellow band and "on hold", "PAID" on the reader.

**Step 1.** say: "That night"
show: The reader's screen changes in place from "PAID" to "23:00".
where: On the reader.
move: The old words lift away, the new rise in.
why: The time on a till's screen is a concrete way to say "later" without a clock or a moon added to the map.

**Step 2.** say: "the café sends all of the day's taps at once"
show: A short column of four amounts, "€4.00" at the top and three others under it, all in vermilion; the column travels up the reader's wire to the café's bank and on to the network.
where: It starts just above the reader and ends beside the network disc, on its left.
move: About a second and a half for the whole trip, without stopping at the café's bank.
why: It is still a message, so it is still vermilion words. The viewer knows the route, so it is quick.

**Step 3.** say: "and the network works out what each bank owes"
show: The column shrinks into a single line, "your bank: €4.00".
where: Beside the network disc.
move: The four amounts slide together and merge in half a second.
why: Of the day's totals only the line that matters to this coffee stays.

**Step 4.** say: "Now the money moves"
show: "€4.00" on its yellow band lifts off at your bank; "on hold" fades; "€50.00" changes in place to "€46.00".
where: At your bank.
move: The band and amount rise a little and hold for a second before they travel; nothing else moves.
why: The first time money itself leaves, and the hold turning into a real charge is the moment the viewer's picture of the tap gets corrected. It gets its own sentence and a pause.

**Step 5.** say: "from your bank to the network"
show: "€4.00" on its band travelling up the right-hand wire.
where: Along the wire from your bank to the network disc.
move: A second and a half, slower than any message has moved, easing in and out.
why: Money is slower and heavier than words in this video; the difference in speed is felt.

**Step 6.** say: "and on to the café's bank"
show: The same band and amount travelling down the left-hand wire; the line beside the network fades.
where: From the network to the café's bank.
move: A second and a quarter.
why: The same route as the question, the other way; the reader is never on the money's path.

**Step 7.** say: "which keeps eight cents as its fee"
show: "€4.00" changes in place to "€3.92"; a small slate "€0.08" drops off below it, to the left, and "fee" appears beside it.
where: Just under the café's bank.
move: The amount changes, the eight cents drops in an arc a short way and settles.
why: The fee is seen coming off the very money that arrived, not stated as a percentage.

**Step 8.** say: "The next day, the café's account shows €3.92"
show: The yellow band under "€3.92" fades away; "€3.92" moves to its resting place under "café's bank".
where: Under the label, mirroring "€46.00" under your bank.
move: The band fades, then the amount slides a short way and settles.
why: Yellow meant set aside; now the money simply belongs to the café, so the band goes.

**Step 9.** say: "That last step is called settlement"
show: "settled" in vermilion, next to "€3.92".
where: To the right of it, clear of the wire.
move: Fades in; everything holds to the end.
why: The term arrives on the finished thing it names. The video ends on the two balances, one at each bank.

**chosen:** Send the money along the same wires the question used, the other way, and never through the reader.
**turnedDown:** Coins flying from the card into the till at the moment of the tap. It is the picture most people already have, and the one the video exists to replace.
**pace:** Quick through the batch (step 2 and 3 together take about three seconds); slow when money first moves (steps 4 and 5, with a pause); quick on the fee; a long hold on the two balances at the end.
**leaves:** The map; "€46.00" under your bank; "€3.92", "settled" and the dropped "€0.08 fee" at the café's bank; "23:00" on the reader. The end of the video.

<!-- end scene plan -->

## The drawing of scenes 1 and 2

Only these two scenes' code is shown; scene 3 was drawn the same way from its plan. Both scenes run the same program under the same id, `m`. The program draws every place and wire, and each place appears on the spoken moment given in its settings (`shop=@37`); its two `action`s, `tap` and `beep`, are played by name with `do act`. The language around it moves the question along the program's wire paths with `do follow`, changes words in place, lights and pulses. Scene 2 opens with `@0 carry` and the same `run` line, so the map and the question start exactly where scene 1 left them.

Scene 1 narration: "You tap your card on the café's reader, and it asks for four euros. That money does not move yet. The reader only sends a question: can this card pay four euros? The question goes first to the café's bank, then on to the card network, which knows whose card it is, and then to your bank, the only one that can say yes."

```scene
program clearing shop=-1 net=-1 yours=-1 ask=-1 bal=-1 hold=-1 doc="A café's card reader with a card under it, the café's bank, the card network and your bank, joined by wires a question can travel along; your bank can set part of an account on hold."
  // Places, in the program's own box. Wires are paths, so the language can send the question along them.
  const shopX = W * 0.2, yoursX = W * 0.8, roofY = H * 0.21, baseY = H * 0.41, netY = H * 0.1, netR = W * 0.09;
  const shown = (id, when, how, frames) => { if (when > T0) appear(id, when, how, frames); };
  const bank = (id, cx, when) => {
    const g = group(id, { x: cx, y: 0 });
    path(id + "Roof", { parent: id, points: [-170, roofY + 110, 0, roofY, 170, roofY + 110], closed: 1, fill: "block", stroke: "ink", strokeWidth: 6 });
    for (const dx of [-105, 0, 105]) path(id + "Col" + dx, { parent: id, points: rect(dx - 24, roofY + 125, 48, baseY - roofY - 150), closed: 1, fill: "block", stroke: "ink", strokeWidth: 6 });
    path(id + "Base", { parent: id, points: rect(-175, baseY - 22, 350, 30), closed: 1, fill: "block", stroke: "ink", strokeWidth: 6 });
    shown(g, when, "pop", 12);
    return g;
  };
  const wire = (id, pts, when) => { const p = path(id, { points: pts, stroke: "slate", strokeWidth: 8 }); shown(p, when, "draw", 12); return p; };
  // The reader, drawn around its own centre so it can squash in place.
  group("reader", { x: W * 0.5, y: H * 0.68 });
  path("body", { parent: "reader", points: rect(-150, -210, 300, 420), closed: 1, fill: "ink" });
  path("screen", { parent: "reader", points: rect(-120, -180, 240, 140), closed: 1, fill: "paper" });
  text("screenText", { parent: "reader", x: 0, y: -110, text: "€4.00", size: 64, color: "ink", weight: 800 });
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) path("key" + r + c, { parent: "reader", points: circle((c - 1) * 70, 20 + r * 70, 20), closed: 1, fill: "slate" });
  // The card, drawn around its own centre; the tap springs it up against the reader and back.
  group("card", { x: W * 0.5, y: H * 0.91 });
  path("cardBody", { parent: "card", points: rect(-190, -110, 380, 220), closed: 1, fill: "accent" });
  path("chip", { parent: "card", points: rect(-140, -40, 70, 56), closed: 1, fill: "highlight" });
  action("tap", [{ target: "card", behavior: "settle", args: { dy: -130, frames: 9, bounce: 0.2 } }, { target: "card", behavior: "settle", args: { dy: 130, frames: 12 }, delay: 16 }]);
  action("beep", [{ target: "reader", behavior: "squash", args: { amount: 0.08, frames: 14 } }]);
  bank("shop", shopX, args.shop);
  bank("yours", yoursX, args.yours);
  shown(path("net", { points: circle(W * 0.5, netY, netR), closed: 1, fill: "teal" }), args.net, "pop", 12);
  const label = (id, s, x, y, when, anchor) => shown(text(id, { text: s, x, y, size: 50, color: "ink", weight: 600, anchor: anchor ?? "middle" }), when, "fade", 10);
  // The café's bank's name sits left of centre, clear of where the reader's wire meets the base.
  label("shopName", "café's bank", shopX - 45, baseY + 60, args.shop);
  label("yoursName", "your bank", yoursX, baseY + 60, args.yours);
  label("netName", "card network", W * 0.5 + netR + 40, netY - 6, args.net, "start");
  wire("w1", [W * 0.5 - 130, H * 0.68 - 215, shopX + 150, baseY + 8], args.shop);
  wire("w2", [shopX, roofY - 8, W * 0.5 - netR * 0.86, netY + netR * 0.52], args.net);
  wire("w3", [W * 0.5 + netR * 0.86, netY + netR * 0.52, yoursX, roofY - 8], args.yours);
  // The question: words that travel. It waits just above the reader until it is sent.
  shown(text("msg", { text: "€4.00?", x: W * 0.5, y: H * 0.68 - 260, size: 60, color: "accent", weight: 800 }), args.ask, "pop", 10);
  if (args.bal > 0) {
    // Your account: the balance, and under it the part put on hold, on a yellow band. It stays at your bank.
    const by = baseY + 150, hy = baseY + 250;
    shown(text("bal", { text: "€50.00", x: yoursX, y: by, size: 64, color: "ink", weight: 800 }), args.bal, "fade", 10);
    const band = path("band", { points: rect(yoursX - 120, hy - 50, 0, 70), closed: 1, fill: "highlight" });
    anim(band, "points", args.hold + 8, args.hold + 20, (t) => rect(yoursX - 120, hy - 50, 240 * t, 70));
    shown(text("held", { text: "€4.00", x: yoursX, y: hy, size: 64, color: "ink", weight: 800 }), args.hold, "pop", 10);
    shown(text("holdName", { text: "on hold", x: yoursX, y: hy + 70, size: 46, color: "slate", weight: 600 }), args.hold + 16, "fade", 10);
  }
end
@0
run clearing m w=1000 h=1600 shop=@37 net=@44 yours=@55 ask=@23
camera m at=0.05,0.36,0.95,1
@1 keep
do act m verb=tap
@10 keep
do pulse m.screenText size=1.2
@15 keep
do pulse m.cardBody size=1.06
@33 keep
camera zoom=1 frames=20
@38 keep
do follow m.msg path=m.w1 to=0.35 frames=22
@45 keep
do follow m.msg path=m.w2 to=0.75 frames=22
@49 keep
do pulse m.chip size=1.3
@56 keep
do follow m.msg path=m.w3 to=0.55 frames=22
@58 keep
light m.yours
```

Scene 2 narration: "Your bank checks your account. There are fifty euros in it, so the answer is yes, and four of those euros are put on hold. They are still yours, but you cannot spend them now. The yes goes back the same way: the network, the café's bank, the reader, and the reader beeps. All of that took about two seconds, and not one cent has moved."

```scene
program clearing shop=-1 net=-1 yours=-1 ask=-1 bal=-1 hold=-1 doc="A café's card reader with a card under it, the café's bank, the card network and your bank, joined by wires a question can travel along; your bank can set part of an account on hold."
  // Places, in the program's own box. Wires are paths, so the language can send the question along them.
  const shopX = W * 0.2, yoursX = W * 0.8, roofY = H * 0.21, baseY = H * 0.41, netY = H * 0.1, netR = W * 0.09;
  const shown = (id, when, how, frames) => { if (when > T0) appear(id, when, how, frames); };
  const bank = (id, cx, when) => {
    const g = group(id, { x: cx, y: 0 });
    path(id + "Roof", { parent: id, points: [-170, roofY + 110, 0, roofY, 170, roofY + 110], closed: 1, fill: "block", stroke: "ink", strokeWidth: 6 });
    for (const dx of [-105, 0, 105]) path(id + "Col" + dx, { parent: id, points: rect(dx - 24, roofY + 125, 48, baseY - roofY - 150), closed: 1, fill: "block", stroke: "ink", strokeWidth: 6 });
    path(id + "Base", { parent: id, points: rect(-175, baseY - 22, 350, 30), closed: 1, fill: "block", stroke: "ink", strokeWidth: 6 });
    shown(g, when, "pop", 12);
    return g;
  };
  const wire = (id, pts, when) => { const p = path(id, { points: pts, stroke: "slate", strokeWidth: 8 }); shown(p, when, "draw", 12); return p; };
  // The reader, drawn around its own centre so it can squash in place.
  group("reader", { x: W * 0.5, y: H * 0.68 });
  path("body", { parent: "reader", points: rect(-150, -210, 300, 420), closed: 1, fill: "ink" });
  path("screen", { parent: "reader", points: rect(-120, -180, 240, 140), closed: 1, fill: "paper" });
  text("screenText", { parent: "reader", x: 0, y: -110, text: "€4.00", size: 64, color: "ink", weight: 800 });
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) path("key" + r + c, { parent: "reader", points: circle((c - 1) * 70, 20 + r * 70, 20), closed: 1, fill: "slate" });
  // The card, drawn around its own centre; the tap springs it up against the reader and back.
  group("card", { x: W * 0.5, y: H * 0.91 });
  path("cardBody", { parent: "card", points: rect(-190, -110, 380, 220), closed: 1, fill: "accent" });
  path("chip", { parent: "card", points: rect(-140, -40, 70, 56), closed: 1, fill: "highlight" });
  action("tap", [{ target: "card", behavior: "settle", args: { dy: -130, frames: 9, bounce: 0.2 } }, { target: "card", behavior: "settle", args: { dy: 130, frames: 12 }, delay: 16 }]);
  action("beep", [{ target: "reader", behavior: "squash", args: { amount: 0.08, frames: 14 } }]);
  bank("shop", shopX, args.shop);
  bank("yours", yoursX, args.yours);
  shown(path("net", { points: circle(W * 0.5, netY, netR), closed: 1, fill: "teal" }), args.net, "pop", 12);
  const label = (id, s, x, y, when, anchor) => shown(text(id, { text: s, x, y, size: 50, color: "ink", weight: 600, anchor: anchor ?? "middle" }), when, "fade", 10);
  // The café's bank's name sits left of centre, clear of where the reader's wire meets the base.
  label("shopName", "café's bank", shopX - 45, baseY + 60, args.shop);
  label("yoursName", "your bank", yoursX, baseY + 60, args.yours);
  label("netName", "card network", W * 0.5 + netR + 40, netY - 6, args.net, "start");
  wire("w1", [W * 0.5 - 130, H * 0.68 - 215, shopX + 150, baseY + 8], args.shop);
  wire("w2", [shopX, roofY - 8, W * 0.5 - netR * 0.86, netY + netR * 0.52], args.net);
  wire("w3", [W * 0.5 + netR * 0.86, netY + netR * 0.52, yoursX, roofY - 8], args.yours);
  // The question: words that travel. It waits just above the reader until it is sent.
  shown(text("msg", { text: "€4.00?", x: W * 0.5, y: H * 0.68 - 260, size: 60, color: "accent", weight: 800 }), args.ask, "pop", 10);
  if (args.bal > 0) {
    // Your account: the balance, and under it the part put on hold, on a yellow band. It stays at your bank.
    const by = baseY + 150, hy = baseY + 250;
    shown(text("bal", { text: "€50.00", x: yoursX, y: by, size: 64, color: "ink", weight: 800 }), args.bal, "fade", 10);
    const band = path("band", { points: rect(yoursX - 120, hy - 50, 0, 70), closed: 1, fill: "highlight" });
    anim(band, "points", args.hold + 8, args.hold + 20, (t) => rect(yoursX - 120, hy - 50, 240 * t, 70));
    shown(text("held", { text: "€4.00", x: yoursX, y: hy, size: 64, color: "ink", weight: 800 }), args.hold, "pop", 10);
    shown(text("holdName", { text: "on hold", x: yoursX, y: hy + 70, size: 46, color: "slate", weight: 600 }), args.hold + 16, "fade", 10);
  }
end
@0 carry
run clearing m w=1000 h=1600 bal=@7 hold=@17
camera zoom=1
@2 keep
light m.yours
@15 keep
do replaceInPlace m.msg text="yes"
@27 keep
do pulse m.held
@38 keep
do follow m.msg path=m.w3 from=0.55 to=0.15 frames=20
@43 keep
do follow m.msg path=m.w2 from=1 to=0 frames=18
@46 keep
do follow m.msg path=m.w1 from=0.8 to=0 frames=16
@52 keep
set m.msg opacity=0
do act m verb=beep
do replaceInPlace m.screenText text="PAID"
@61 keep
light m.yours
```

Each of scene 2's nine planned steps is one or two lines of its code, at the word the step names. What is new to the picture (the balance, the band) is drawn by the program on a spoken moment; what acts on things already there (the reply, the trip back, the beep) is a line of the language.
