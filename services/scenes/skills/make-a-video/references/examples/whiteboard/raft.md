# From plan to drawing: three servers, one history (whiteboard)

One video carried through all three levels: its whole-video plan, the plan of every scene, then the narration and code of two scenes in a row. The topic is unrelated to yours. What to take is the thinking: how much a plan decides before anything is drawn, and how a plan line turns into a state on a spoken word. What is free: the topic, the layout, the ids, the number of scenes, how a plan is worded.

## 1. The whole-video plan (`plan_video`)

<!-- video plan -->

**viewer:** Knows a server is a computer that stores data and that it can crash. Has never met a log, a leader, a majority or "committed"; all four are new and are shown before they are named.

**goal:** Can say why "a majority" is enough both to keep a command and to pick a leader, and why a crash costs time but never a kept command.

**path:** The video stands on one small cluster: servers A, B and C, each with its own log of four slots, and tiny real commands such as x=4. Scene 1 only places the parts, so nothing later acts on a thing the viewer has not seen. Scene 2 is the one slow, whole case: a single write followed from the leader's log to a second copy to "two of three", one change to a sentence. Scene 3 runs the same write with a server down in about half the time, and the viewer recognises it. Elections come only after that (scene 4), and reuse the sign for a majority that the writes taught, so a vote reads as the same idea and needs little time. Scene 5 reads a rule off the board as it already stands; scene 6 repairs the hole left in scene 3. No general statement is written anywhere: the closing sentence is spoken over the finished picture. Terms in the order they arrive: "log" and "slot" in scene 1, on the columns as they are drawn; "leader", "majority" and "committed" in scene 2, each on the moment the thing happens; "vote" in scene 4.

**leftOut:** Heartbeats, term numbers, replies to clients, changing the set of servers. All true; none is needed to see why two of three is enough, and each would be a second thing to track on a board that already holds twelve cells.

**carries:** One board all video, and a cell never moves once written. An empty slot stays drawn, so a hole can be seen. Blue means "leads now" and nothing else. A brace labelled "2 of 3" always means a majority, under cells or under servers. A light never stays on past its sentence.

**scenes:**
1. idea: each server keeps its own log, slot by slot; equal logs mean equal servers. needs: nothing. newTerms: log, slot.
2. idea: a command is kept once a majority holds it (one write, in full). needs: servers, logs, slots. newTerms: leader, majority, committed.
3. idea: with a server down the same steps still work, and that server falls behind. needs: the write of scene 2.
4. idea: when the leader dies, a majority of votes makes a new one. needs: "2 of 3" from scenes 2 and 3. newTerms: vote.
5. idea: a server votes only for a log at least as long as its own, so the new leader has every kept command. needs: C's hole from scene 3, the vote from scene 4.
6. idea: the new leader fills the hole; the logs match again. needs: the hole, the new leader.

<!-- end video plan -->

## 2. Every scene's plan (`plan_scene`)

Each scene is sent as `opens`, its `steps` (each with `say`, `show`, `where`, `move`, `why`), then `chosen`, `turnedDown`, `pace` and `leaves`.

### Scene 1

<!-- scene plan 1 -->

**opens:** The board is empty when the voice starts.

1. **say:** "Three servers"
   **show:** Three circles lettered A, B and C, all the same size, each about a fifth of the board's width.
   **where:** In a row across the top of the board, left to right, with a clear gap between them so each reads as its own machine.
   **move:** Drawn on one stroke after another, A then B then C, not popped in.
   **why:** The eye follows the row once and counts three; the letters are on the circles, so there is nothing to match up.
2. **say:** "Each one keeps a log"
   **show:** Twelve empty slots in a pale line, four for each server. A slot is a little narrower than its server and about half as tall as it is wide.
   **where:** A column of four under each circle, one above the other. The gap between two rows is nearly as tall as a slot, which leaves room later for a mark between rows.
   **move:** Drawn on column by column, quickly, in the pale line.
   **why:** The log is on the board as a place before anything is written in it. Pale reads as "waiting", and it is what lets a missing entry be seen later as a hole.
3. **say:** "Slot one"
   **show:** x=4, written three times; the three top slots take the full ink line.
   **where:** In the top slot of all three columns, so the three copies sit in one straight row.
   **move:** All three written at the same moment.
   **why:** "The same command in the same slot" becomes something seen along a row; the voice does not have to carry it.
4. **say:** "Slot two"
   **show:** y=2, written three times, the slots turning to full ink the same way.
   **where:** In the second slot of all three columns, a second straight row under the first.
   **move:** The same as step 3, a little quicker.
   **why:** A second row makes the pattern: rows fill from the top, and they fill straight across.
5. **say:** "While the logs match"
   **show:** The six filled cells, lit together.
   **where:** Where they are; nothing is added.
   **move:** They light for about two seconds, then go back to plain ink before the scene ends.
   **why:** The light says "these are the same" once. Whatever a scene ends on stays on the board, and a light left on would no longer mean anything in scene 2.

**chosen:** One column of slots for each server, so every server visibly holds its own copy.
**turnedDown:** A single shared list in the middle with arrows out to the servers. It is tidier, but it hides that the copies are separate, and the copies drifting apart is the whole subject.
**pace:** Even and unhurried. Nothing here is hard; the scene only has to leave the parts in place.
**leaves:** Three plain circles, two full rows, two empty pale rows. No light, no color.

<!-- end scene plan -->

### Scene 2

This is the slow scene: each sentence gets one change, and nothing else on the board moves while it plays.

<!-- scene plan 2 -->

**opens:** The board as scene 1 left it: three plain circles, rows one and two full, rows three and four empty and pale.

1. **say:** "Here, A leads"
   **show:** A's circle and its letter, in the leader's color, blue.
   **where:** Where A already is. B and C stay as they were.
   **move:** The color changes and the circle gives one short pulse.
   **why:** The color is the only sign of leading, so there is no word "leader" to read while the voice is saying it.
2. **say:** "A writes it in slot three"
   **show:** x=5; the slot takes the full ink line.
   **where:** A's third slot. For the next few seconds A's column is one entry longer than the other two.
   **move:** Drawn in, then left alone for a whole sentence.
   **why:** That unevenness is the question the rest of the scene answers, so the viewer is given time to see it.
3. **say:** "sends a copy"
   **show:** A short arrow.
   **where:** From the right edge of A's new cell across the gap to B's empty third slot. It covers only that gap; it does not start from A's circle.
   **move:** Drawn from A's side toward B.
   **why:** The copy comes from the entry, not from the server in general, and the arrow says so by where it starts.
4. **say:** "B writes it down"
   **show:** x=5 in full ink; the arrow goes.
   **where:** B's third slot.
   **move:** The arrow is removed at the same moment the copy is drawn in.
   **why:** There is never an arrow pointing at a cell that is already full, and the two short sentences get one change each.
5. **say:** "Now two of the three"
   **show:** A brace as wide as the two cells together, with "2 of 3" written under its middle.
   **where:** Under A's and B's third slots, in the gap between row three and row four, touching neither row.
   **move:** Drawn on, then held.
   **why:** The count is written on the two cells it counts, not off to the side, so the eye does not travel to find what "two" refers to.
6. **say:** "committed"
   **show:** The two cells, lit.
   **where:** A's and B's third slots, above the brace.
   **move:** They light on the word and hold.
   **why:** This is the only light in the scene, and it comes on the word the scene exists for.
7. **say:** "C's copy lands"
   **show:** x=5 in full ink; the brace and its label go.
   **where:** C's third slot, completing row three across all three columns.
   **move:** The brace and label are removed and the cell is drawn in, quickly.
   **why:** It is late on purpose: the entry was already kept before C had it. The board is plain again, so the next scene starts clean.

**chosen:** Count the copies where they sit, with a brace under the cells that hold them.
**turnedDown:** A "committed" stamp or a tick on the entry, which names the result without showing what made it true.
**pace:** Slow up to "committed": two to five seconds of stillness after each change. The last two sentences go quickly.
**leaves:** Three full rows; A in blue; no brace, no arrow, no light.

<!-- end scene plan -->

### Scene 3

The same write again, in about half the time. The viewer has watched each move once; now they only need to see that it still works with a server missing.

<!-- scene plan 3 -->

**opens:** Scene 2's board: three full rows, A in blue, B and C plain, row four empty and pale.

1. **say:** "C crashes"
   **show:** C's circle faded to grey, with a large cross over it, corner to corner and a little wider than the circle.
   **where:** On C. C's column of slots is left exactly as it is.
   **move:** The circle fades and the cross is drawn at once.
   **why:** The server is gone; what it had already stored is not. Leaving the column alone says that without a word.
2. **say:** "A writes it"
   **show:** x=9 in full ink.
   **where:** A's fourth slot.
   **move:** Drawn in, at once.
   **why:** The viewer knows this move; it needs no stillness around it.
3. **say:** "B copies it"
   **show:** x=9 in full ink. No arrow this time.
   **where:** B's fourth slot.
   **move:** Drawn in straight after step 2.
   **why:** The viewer already knows how a copy travels, and drawing the arrow again would slow a scene whose point is that this is routine.
4. **say:** "two of three"
   **show:** The brace, its "2 of 3" label and the light on the two cells, all together.
   **where:** Under A's and B's fourth slots; the brace hangs below the bottom row, where the board is empty.
   **move:** All three arrive in the same moment. Scene 2 gave them three separate sentences.
   **why:** The speed is the message: the same sign, recognised before the voice has finished.
5. **say:** "But C's log stops"
   **show:** A short arrow pointing up; the brace and label go and the two cells return to plain ink.
   **where:** Below C's empty fourth slot, pointing at it.
   **move:** Drawn on, then held to the end of the scene.
   **why:** It is the only new thing on the board, and it stays: scenes 5 and 6 both come back to this hole.

**chosen:** Repeat scene 2's picture one row lower, so the viewer recognises it.
**turnedDown:** Showing the crash as a dramatic event (a flash, a shake). The crash is not the subject; the write surviving it is.
**pace:** Fast through the write: the two cells, the brace and the light all land within about three seconds. Then about five seconds with nothing moving while the voice says the cluster kept working. Slow only on the last sentence, where the pointer arrives and holds.
**leaves:** A in blue; C grey and crossed out; rows one to three full; row four full for A and B and empty for C, with the pointer under it.

<!-- end scene plan -->

### Scene 4

<!-- scene plan 4 -->

**opens:** Scene 3's board: A in blue, C grey and crossed out, the pointer under C's empty fourth slot.

1. **say:** "C comes back"
   **show:** C's circle, drawn again clean.
   **where:** The same place and size as before. Its column, with the hole in it, does not change.
   **move:** The crossed-out circle is wiped off and the clean one drawn in its place.
   **why:** C is back but still one entry short; the picture keeps both facts.
2. **say:** "Then the leader dies"
   **show:** A's circle grey, its blue gone, with the same corner-to-corner cross C had.
   **where:** On A.
   **move:** It fades and is crossed, then the board is left alone for a full sentence.
   **why:** For the first time no circle on the board is blue. A cluster with nobody leading is the problem this scene solves, so the viewer is given time to notice it.
3. **say:** "each starts a timer"
   **show:** Two thin bars, each as wide as its circle.
   **where:** Just above B's circle and just above C's.
   **move:** Both start emptying from the right, at visibly different speeds.
   **why:** The viewer watches a race and sees who wins; the voice does not have to announce it.
4. **say:** "B's runs out first"
   **show:** B's bar empty; C's frozen about a third full.
   **where:** Where the bars are.
   **move:** B's circle pulses once.
   **why:** The pulse puts the eye on the server that is about to act.
5. **say:** "asks C for its vote"
   **show:** An arrow.
   **where:** From B's circle to C's, across the gap between them.
   **move:** Drawn from B toward C.
   **why:** The request has a direction, and the next step answers it the other way.
6. **say:** "C says yes"
   **show:** A second arrow, bowed a little; both timer bars go.
   **where:** Back from C to B, bowed so the two arrows do not lie on top of each other.
   **move:** Drawn from C toward B as the bars are removed.
   **why:** With the bars gone, only the two arrows are left to look at.
7. **say:** "two of three"
   **show:** The same brace as in scenes 2 and 3, with the same "2 of 3" label.
   **where:** Under circles B and C, in the gap between the servers and the first row.
   **move:** Drawn on and held.
   **why:** The viewer has met this sign twice as "enough copies". Seeing it under two servers makes a vote and a write read as one idea.
8. **say:** "B leads"
   **show:** B's circle and letter in blue; the arrows and brace go.
   **where:** On B.
   **move:** The arrows and brace are removed as the color changes.
   **why:** Blue is back on the board, on a different server: the problem from step 2 is answered.

**chosen:** Reuse the majority brace for the vote.
**turnedDown:** A tally of ballots beside each server, which would be a second way of counting for the same idea.
**pace:** Slow on the two arrows and the brace. The timers are quick, about two seconds.
**leaves:** B in blue; A grey and crossed out; C plain; the hole and its pointer still under C's column.

<!-- end scene plan -->

### Scene 5

Nothing new about the cluster is drawn. The scene reads what is already on the board, and that is its point: the rule can be checked against what the viewer has watched happen.

<!-- scene plan 5 -->

**opens:** Scene 4's board: B in blue, A crossed out, C plain and one slot short, the pointer under the hole.

1. **say:** "only for a log at least as long as its own"
   **show:** B's four filled cells, lit.
   **where:** B's column.
   **move:** They light one after another from the top slot down, about a third of a second each, and stay lit.
   **why:** Lighting top to bottom makes the viewer count the length.
2. **say:** "C's is shorter"
   **show:** C's cells, lit the same way; the fourth slot stays pale and empty with the pointer under it.
   **where:** C's column, beside B's.
   **move:** Top down, stopping after the third. Both columns hold, then go back to plain ink.
   **why:** Two lit columns of different heights stand side by side, and the difference is one slot. The comparison is seen, not told.
3. **say:** "had C's timer run out first"
   **show:** An arrow.
   **where:** From C's circle to B's, the request the other way round from scene 4.
   **move:** Drawn from C toward B.
   **why:** It is scene 4's picture mirrored, so the viewer expects scene 4's answer.
4. **say:** "B would say no"
   **show:** A small cross.
   **where:** Over the middle of that arrow. B's circle does not change.
   **move:** Drawn on, then held about three seconds with nothing else moving.
   **why:** The refusal is the new thing in this scene, so it gets the stillness.
5. **say:** "one vote of three"
   **show:** C's circle alone, lit. No brace is drawn.
   **where:** On C.
   **move:** It lights and holds.
   **why:** The viewer has seen the brace under two things three times by now; one lit circle with no brace reads as "not enough" without a word.
6. **say:** "so the leader always has every kept command"
   **show:** The four cells of B's column, lit once more; the arrow and its cross go.
   **where:** B's column.
   **move:** The arrow and cross are removed, the column lights briefly, then lets go.
   **why:** It ends on the full log of the server that leads, which is the claim.

**chosen:** Compare the two columns already on the board.
**turnedDown:** Writing the rule out as a sentence. The voice is saying it, and reading it at the same time would compete with listening; the columns are the rule.
**pace:** Quick through the two columns, since they are a reminder. Slow on the refusal.
**leaves:** The board exactly as scene 4 left it; nothing added.

<!-- end scene plan -->

### Scene 6

<!-- scene plan 6 -->

**opens:** B in blue, A grey and crossed out, C one slot short with the pointer under the hole.

1. **say:** "B checks slot four"
   **show:** B's fourth cell, lit, and a small cross no bigger than a slot.
   **where:** The cross sits inside C's empty fourth slot, level with B's lit cell.
   **move:** Both arrive together and hold about three seconds.
   **why:** They do not match, and the two things to compare are in one row.
2. **say:** "then slot three"
   **show:** B's third cell and C's third cell, lit together; the small cross goes and B's fourth cell returns to plain ink.
   **where:** One row up: the same x=5 in the same row of both columns.
   **move:** The lower pair lets go as the upper pair lights; held about three seconds.
   **why:** This is where the two logs agree. It is the alignment along a row from scene 1, now used as a test, and walking back one row is the one new move in the scene.
3. **say:** "and sends everything after it"
   **show:** A short arrow, the same as in scene 2.
   **where:** From the right edge of B's x=9 to C's fourth slot, across the gap.
   **move:** Drawn from B's side toward C, quickly.
   **why:** It is scene 2's move again, so it needs no time.
4. **say:** "C writes it down"
   **show:** A full cell with x=9; the arrow, the empty slot and the pointer under it all go.
   **where:** In the place of C's empty fourth slot.
   **move:** The empty slot and pointer are wiped off together and the full cell is drawn in the same place.
   **why:** The hole that has been on the board since scene 3 is gone, which is the picture of the repair.
5. **say:** "every server holds every kept command"
   **show:** All twelve filled cells, lit together. A's column lights too, although A is still crossed out.
   **where:** Four rows straight across three columns.
   **move:** They light at once and hold.
   **why:** It is the last picture of scene 1 again, two rows taller. A's column lighting says what it stored was never lost.
6. **say:** "failures cost time, not history"
   **show:** Nothing added; the lights are let go. The closing line is not written on the board.
   **where:** The full grid stays as the thing to look at.
   **move:** The lights fade and the board holds to the end.
   **why:** The voice says the line and the captions carry it. Writing it too would be new reading at the moment the viewer should be looking at the result.

**chosen:** End on the same picture the video opened with.
**turnedDown:** A list of three rules as a summary, which would be new reading over the finished picture.
**pace:** Slow on the two checks, about three seconds each. Quick on the copy. Then the full grid holds for the last sentence.
**leaves:** The full grid, B in blue, A crossed out. The end of the video.

<!-- end scene plan -->

## 3. Two scenes in a row, as written

Code is shown for scenes 2 and 3 only; the other four were drawn the same way from their plans. Scene 1 left on the board three circles (`A`, `B`, `C`) and twelve slots (`la1` to `lc4`), with rows 1 and 2 filled. In this style the board stays from scene to scene. A scene lists again, in its first state, only the earlier things it is going to change, with the same id and place; marks and arrows can attach to anything already there.

Scene 2 narration: "One server is the leader, and only the leader takes new commands. Here, A leads. A new command arrives: set x to five. A writes it in slot three of its own log. Then it sends a copy to B. B writes it down. Now two of the three servers hold it. That is a majority, and that makes it committed: it can never be lost. C's copy lands a moment later. It was already safe."

```scene
@0
board b1 w=1 h=1
  circle A "A" at=18,13 w=230 h=230
  box la3 at=18,66 w=210 h=125 role=muted
  box lb3 at=50,66 w=210 h=125 role=muted
  box lc3 at=82,66 w=210 h=125 role=muted
@13 keep
  circle A "A" at=18,13 w=230 h=230 role=key into=b1
do pulse A frames=16
@24 keep enter=draw
  box la3 "x=5" at=18,66 w=210 h=125 into=b1
@35 keep
arrow la3 -> lb3 id=send
@41 keep enter=draw
drop send
  box lb3 "x=5" at=50,66 w=210 h=125 into=b1
@45 keep
mark brace la3,lb3 "2 of 3" id=maj
@60 keep
light la3 lb3
@68 keep enter=draw
drop maj
  box lc3 "x=5" at=82,66 w=210 h=125 into=b1
```

Scene 3 narration: "Now C crashes. The next command sets x to nine. Same steps: A writes it in slot four, B copies it, two of three, committed. The cluster kept working with one server down. But C's log stops at three."

```scene
@0
board b1 w=1 h=1
  circle C "C" at=82,13 w=230 h=230
  box la4 at=18,82 w=210 h=125 role=muted
  box lb4 at=50,82 w=210 h=125 role=muted
  box lc4 at=82,82 w=210 h=125 role=muted
@2 keep
  circle C "C" at=82,13 w=230 h=230 role=muted into=b1
mark cross C
@13 keep enter=draw
  box la4 "x=9" at=18,82 w=210 h=125 into=b1
@19 keep enter=draw
  box lb4 "x=9" at=50,82 w=210 h=125 into=b1
@21 keep
mark brace la4,lb4 "2 of 3" id=maj2
light la4 lb4
@36 keep
drop maj2
mark pointer lc4 side=bottom
```

Scene 3 is scene 2's plan run again with steps dropped: no arrow, and the brace, its label and the light arrive in one state.
