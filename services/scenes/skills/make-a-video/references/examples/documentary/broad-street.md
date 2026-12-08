# Broad Street, 1854: how a map of the dead pointed at a pump (documentary)

A documentary video on John Snow's cholera map, from the whole-video plan to the plan of each of its five scenes, then the words and code of scenes 3 and 4. It stands on a real document shown large, and it cuts to a drawn map only where the document stops. Take how far each plan decides things before drawing starts; the subject, the pictures, the ids and the number of scenes belong to this video only.

## The pictures this video kept

A documentary job finds its evidence and keeps it with `save_image`; a scene shows only what was kept, by name.

- `snowmap`: John Snow's map of the cholera deaths around Broad Street, Soho, from the second edition of *On the Mode of Communication of Cholera* (1855). Public domain, found on Wikimedia Commons, kept with its credit. Its `w` and `h` below give its shape; every `at=` inside it was read off the kept picture by looking at it.

Hampstead and Islington lie off the edge of Snow's map, so scene 4 uses the shelf's `map` piece, which draws real places from their latitude and longitude, and no picture.

## The whole-video plan (`plan_video`)

<!-- video plan -->

`viewer`: Knows cholera as a deadly illness of the past, and that a city street once had pumps where people filled buckets. Does not know that in 1854 most doctors blamed foul air, has never seen Snow's map, and has never thought of a map of deaths as a test with a yes or a no.

`goal`: Can say why Snow's map pointed at one pump and not at the air of Soho: the dead lived nearest that pump, people beside it who drank other water were spared, and a woman miles away who drank it died.

`path`: The video stands on one real document, Snow's own map, kept as a picture and seen whole in four of the five scenes, at the same place and size each time. Scene 1 teaches how to read it on one house before the whole map: each black bar is one death, counted under a dot the viewer watches arrive, then the camera steps back and the bars are seen crowding round one pump. Scene 2 is the one slow case, with Snow's own numbers for the outbreak's first three days: 83 deaths, only 10 in houses clearly nearer another pump, and 7 of those 10 known to drink Broad Street water anyway, an eighth probably. Each number gets a sentence and a pause. Scenes 3 and 4 run the same test on the exceptions, each in about half the time: the people beside the pump who stayed well (scene 3), and the woman far from it who fell ill (scene 4, a cut to a drawn map, because Hampstead is off Snow's paper). Scene 5 gives the cause that was found later under the street, and the closing claim is spoken over the map, never written. Terms: "street pump" in scene 1, on the dot as it lands; "cesspool" in scene 5, on the thing as it is lit. "Foul air" is the doctors' idea in plain words; the word for it is not used.

`leftOut`: Snow's comparison of two South London water companies, the curve of deaths by day, the cholera germ found thirty years later, and the old word "miasma". All true and famous; each is a second story, and none is needed to see why this map points at this pump.

`carries`: Snow's map, the same picture at the same place and size whenever it is up. A brass dot on the Broad Street pump from the end of scene 1 to the end. An orange band lies across a building only while the voice holds it up as a test case. Numbers sit under the map in two columns, grey for what was expected or counted, brass for what happened. A tag on the map holds at most three words.

`scenes`:

| # | idea | needs | newTerms |
|---|---|---|---|
| 1 | Each bar on Snow's map is one death in that house, and the bars crowd round one pump. | nothing | street pump |
| 2 | The walking test: nearly all of the first days' dead lived nearest the Broad Street pump, and of the 10 who did not, 7 drank from it anyway and an eighth probably did. | reading a bar from 1; the pump dot | |
| 3 | People beside the pump who did not use it stayed well: a workhouse and a brewery, each with its own well. | the test of 2, "who drank from it" | |
| 4 | The test run the other way: a widow miles away who drank Broad Street water died, and so did her niece. | the test of 2 and 3; the pump dot | |
| 5 | The cause was under the street: the pump's well lay a few feet from a cesspool where a sick baby's washing had been emptied. | the map, the pump dot | cesspool |

<!-- end video plan -->

## The plan of each scene (`plan_scene`)

Each is sent as `opens`, then `steps` (every one with `say`, `show`, `where`, `move` and `why`), then `chosen`, `turnedDown`, `pace` and `leaves`.

### Scene 1

<!-- scene plan 1 -->

**opens:** Snow's map at its first frame, as wide as the frame, with the camera already a little closer than the whole map on the dense middle. No title.

1. `say` "Soho, London, the last days of August 1854"
   `show` The map itself: streets as thin lines, black bars stacked along them, a few small dots marked PUMP.
   `where` Across the top two thirds of the frame, the dense middle of the map in the middle of the view.
   `move` The camera drifts slowly closer the whole sentence; nothing is added.
   `why` The real document is the first thing seen, so everything after is read as evidence, not illustration.
2. `say` "Each of these black bars"
   `show` One house on Broad Street with one of the tallest stacks of bars on the map, its front on the street.
   `where` A little left of and above the pump, the house the camera chose because its stack is the tallest near the middle.
   `move` The camera glides in on that one house over about two seconds and stops.
   `why` One house is small enough to count; the whole map is not.
3. `say` "is one person who died in that house"
   `show` Small brass dots, one on each bar of the stack.
   `where` On the bars themselves, in the order they are stacked, from the street outward.
   `move` They pop on one after another, about a third of a second apart; then they hold.
   `why` The viewer counts along with the dots and learns that a bar is a person before the voice moves on.
4. `say` "Snow drew one for every death"
   `show` The whole map again; the counting dots go.
   `where` The map as it was at the first frame.
   `move` The camera pulls back over about three seconds while the dots fade.
   `why` Having read one house, the viewer now reads every stack on the map the same way, without help.
5. `say` "Most doctors blamed foul air from drains and filth"
   `show` Nothing new.
   `where` The whole map.
   `move` It holds for the full sentence.
   `why` The rival idea is heard while the viewer is free to look for a pattern on the map on their own.
6. `say` "But the bars crowd round one spot: a street pump"
   `show` A brass dot on the Broad Street pump, and the tag "Broad Street pump".
   `where` The dot on the map's own pump mark, in the thickest part of the cluster; the tag just above it.
   `move` The dot pops on, the tag fades in a moment later; both hold to the end.
   `why` The eye has already found the cluster; the dot names the one thing at its centre, on the thing itself.

**chosen:** Count one house under the camera, then let the viewer read the whole map the same way.
**turnedDown:** A heat map redrawn over the streets. It shows the cluster more boldly but replaces the record with a picture of it, and the bars as people is what makes it a record.
**pace:** Slow on the one house: three sentences in the same place. The pullback and the pump go quickly.
**leaves:** The whole map with the brass dot on the pump. The tag goes at the cut.

<!-- end scene plan -->

### Scene 2

The slow scene of the video. Each number gets its own sentence, and the picture holds still after it.

<!-- scene plan 2 -->

**opens:** Scene 1's map, whole, with the brass dot on the pump.

1. `say` "Snow took the list of deaths from the outbreak's first three days"
   `show` The number 83 in brass, very large, and under it "deaths, first three days" in grey.
   `where` Under the map, centred, in the dark band the map leaves free.
   `move` The number counts up from nothing to 83 over about two seconds.
   `why` The count is what the rest of the scene divides up, so it arrives first and alone.
2. `say` "and walked from each house to the nearest pump"
   `show` A thin brass path along the streets, from one house in the cluster to the pump dot; the other pumps on the map get small grey dots.
   `where` The path follows the street lines of the map, turning at the corners; the grey dots sit on the map's own PUMP marks.
   `move` The path draws on from the house to the pump over about two seconds; the grey dots pop on together as it finishes.
   `why` "Nearest" means by the streets people walked, and the path shows that before any boundary is drawn.
3. `say` "For most of them, the nearest was Broad Street"
   `show` A dotted brass line enclosing the streets nearer the Broad Street pump than any other, the way Snow drew it for the inquiry; the walking path goes.
   `where` Round the cluster, passing between the pump dot and each grey dot.
   `move` Drawn round in one sweep over about three seconds.
   `why` The line turns "nearest" into an area, and nearly all the bars lie inside it, which the viewer sees without a word.
4. `say` "Only ten lived clearly nearer another pump"
   `show` 83 becomes 73, in brass, on the left; "10" in grey appears on the right with "nearer another pump" under it.
   `where` The two numbers side by side under the map, where 83 was.
   `move` 83 changes in place to 73; then 10 fades in. Two seconds of stillness after.
   `why` The ten are the cases that could break the idea, so they are set apart where the viewer can look at them.
5. `say` "Five of those families sent to Broad Street anyway; they liked its water"
   `show` Ten short black bars in a row, like the map's own, under the grey 10; the first five turn brass.
   `where` Under the 10, filling its column.
   `move` The ten bars draw on together, then five turn brass one after another.
   `why` The same mark as the map, so a bar still reads as one person, now sorted by what they drank.
6. `say` "Three were children at school beside the pump; two were known to drink from it"
   `show` The next two bars turn brass, and the one after them gets a brass outline.
   `where` In the same row.
   `move` The same move as step 5, in half the time.
   `why` The move is known now; only the count is new.
7. `say` "Seven of the ten drank from it for certain, and an eighth probably did"
   `show` Nothing new: seven brass bars, one outlined, two black.
   `where` The row under the 10.
   `move` Everything holds for about three seconds.
   `why` The viewer counts them themselves; the outline keeps "probably" apart from "for certain". The two left black Snow put down to the cholera already about before the outbreak.
8. `say` "So even most of the exceptions led back to the pump"
   `show` The numbers, the row of bars, the dotted line and the grey dots go.
   `where` The map, with only the pump dot left.
   `move` They fade out together over a second.
   `why` Scene 3 asks a new question of the same map, and it starts clean.

**chosen:** Snow's own walking test on his own map, with his numbers, the exceptions drawn as the map's bars.
**turnedDown:** A pie of 73 against 10. It gives the share and hides the ten people, and the ten are where the argument is won.
**pace:** The slowest scene: a pause after 83, after 73 and 10, and after the count of the ten. Steps 5 and 6 run together.
**leaves:** The whole map with the pump dot, nothing else.

<!-- end scene plan -->

### Scene 3 (code below)

<!-- scene plan 3 -->

**opens:** Scene 2's map as it ended: the whole map, the brass dot on the pump, no numbers.

1. `say` "Then Snow looked for the opposite: people close to the pump who stayed well"
   `show` Nothing new.
   `where` The map, the pump dot.
   `move` Holds for the sentence.
   `why` The question is asked over the map, so the viewer searches near the dot before the answer comes.
2. `say` "The workhouse on Poland Street"
   `show` A see-through orange band laid across the workhouse block, and the tag "workhouse".
   `where` The band covers the large building above and a little left of the pump, an empty block with no bars in it; the tag sits on its upper edge.
   `move` The band sweeps across in about half a second; the tag fades in with it.
   `why` A building with no bars in the middle of the cluster is itself the evidence, so it is lit where it is.
3. `say` "more than a hundred would have died"
   `show` "100+" in grey, very large, with "would have died" under it.
   `where` Under the map, in the left half.
   `move` Fades in; then nothing moves for the rest of the sentence.
   `why` Grey is for what was expected; it is shown alone first, so the next number lands against it.
4. `say` "Five did."
   `show` "5" in brass, the same size, with "died" under it.
   `where` In the right half, level with the 100+.
   `move` Pops on, then two seconds of stillness.
   `why` The gap between the two numbers is the finding, and it needs a moment to be seen.
5. `say` "It had its own well."
   `show` The tag's words change to "own well".
   `where` The same tag on the workhouse.
   `move` The words change in place.
   `why` The reason sits on the building it belongs to, not in a sentence elsewhere.
6. `say` "Just past the pump stood a brewery"
   `show` The workhouse band, its tag and the grey 100+ go; a band across the brewery and the tag "brewery".
   `where` The band covers the small building just right of and above the pump; the tag on its upper edge.
   `move` The old marks fade as the new band sweeps on.
   `why` One test case at a time; the second gets the same marks, so it reads as the same question.
7. `say` "Not one died."
   `show` The brass 5 becomes 0.
   `where` In its place under the map.
   `move` It pops in place.
   `why` The number that answers is in the same place as the last answer, so the eye knows where to look.
8. `say` "They were given beer, and the brewery had a well of its own"
   `show` The brewery tag changes to "beer, own well".
   `where` The same tag.
   `move` The words change in place.
   `why` As in step 5, the reason stays on the building.
9. `say` "Neither had drawn water from the pump."
   `show` The numbers and the tag go; both buildings banded at once, and the pump dot lit.
   `where` The two bands either side of the dot, close to it.
   `move` The workhouse band returns as the numbers fade; the dot lights. Held to the end.
   `why` Three things in one frame, two buildings and the pump between them: close to it, and spared, because they did not drink from it.

**chosen:** Light the two buildings inside the cluster on the map, with the expected and real deaths under it.
**turnedDown:** A bar chart of death rates for the workhouse, the brewery and the streets around them. It compares well, but it takes the buildings off the map, and their being beside the pump is the point.
**pace:** Slow on the workhouse: the 100+ alone for a sentence, then the 5 and a hold. The brewery takes about half the time, since it repeats the move.
**leaves:** The map with both buildings banded and the pump dot lit. Scene 4 cuts away from it.

<!-- end scene plan -->

### Scene 4 (code below)

<!-- scene plan 4 -->

**opens:** A cut to a drawn map of London from the shelf's map piece, in place of Snow's paper; only the Broad Street point is on it.

1. `say` "The test also runs the other way"
   `show` The map piece: a quiet square of London, and a brass point named "Broad Street", "the pump" under it.
   `where` The map fills the upper two thirds of the frame; the point a little right of and below its middle.
   `move` The cut lands on the point already there.
   `why` The new map keeps one thing from the old: the pump, in brass, so the viewer knows where they are.
2. `say` "a cart carried a bottle of water from the Broad Street pump"
   `show` A thin brass arrow from the Broad Street point toward the upper left.
   `where` From the point to where Hampstead will appear, a little over half the map's width away.
   `move` Draws on from the pump outward over about a second.
   `why` The arrow is the daily cart, going out from the pump; its length is the distance, at the map's real scale.
3. `say` "to a widow in Hampstead"
   `show` The Hampstead point with its name and "the widow".
   `where` At the arrow's head, near the map's upper left.
   `move` Pops on as the name is said.
   `why` The place lands on its word, at the end of the line that brought the water to it.
4. `say` "She drank it on the thirty-first of August and died two days later"
   `show` "31 Aug → 2 Sept" in large brass.
   `where` Under the map, centred.
   `move` Fades in and holds through the sentence.
   `why` The two dates are the only words worth keeping on screen here: they say how fast.
5. `say` "Her niece drank it too, went home to Islington"
   `show` The dates go; a second arrow from Hampstead east to Islington, and the Islington point with "the niece".
   `where` The point near the right edge of the map, a little below Hampstead.
   `move` The arrow draws on; the point arrives on "Islington".
   `why` The water travelled once more, with the person, and the line says it.
6. `say` "Neither place had any other cholera."
   `show` Nothing new; the two far points each pulse once.
   `where` Hampstead and Islington.
   `move` A single pulse on each, then hold.
   `why` Each far point stands alone on the map: one case where the water went, and none round it.

**chosen:** Real places from their latitude and longitude, so "miles away" is seen as a distance on one scale.
**turnedDown:** An arrow running off the edge of Snow's map toward the words "Hampstead, 3 miles". It says "far" but not how far, and it puts a label in place of a place.
**pace:** Quick, one change for each sentence; only the dates get a hold.
**leaves:** The London map with three points and two arrows. Scene 5 cuts back to Snow's map.

<!-- end scene plan -->

### Scene 5

<!-- scene plan 5 -->

**opens:** A cut back to Snow's map as scene 2 left it: the whole map and the pump dot.

1. `say` "On the eighth of September, the parish had the handle taken off the pump"
   `show` A newspaper-like clipping of Snow's own sentence, "In consequence of what I said, the handle of the pump was removed on the following day.", with his name and 1855 as its source.
   `where` Under the map, across the frame's width.
   `move` The clipping fades in; a highlighter sweeps under "handle" and "removed" as they are read.
   `why` The event is given in the witness's own words, as a record, which is the style's way.
2. `say` "Months later, a curate named Henry Whitehead found the first case"
   `show` The clipping goes; the camera pushes in on the pump and the house close beside it, number 40.
   `where` The house on the map directly behind the pump dot.
   `move` A slow push over about three seconds, then drift.
   `why` The answer is in the same place the map has pointed at all video, only closer.
3. `say` "a baby at number forty, ill before the outbreak began"
   `show` An orange band across number 40, and the tag "No. 40".
   `where` On the house, beside the pump dot.
   `move` The band sweeps on; the tag fades in.
   `why` The house is a test case like the workhouse and the brewery, so it is marked the same way.
4. `say` "Her washing water was tipped into a leaking cesspool"
   `show` A short brass arrow from the house to the pump dot, and the tag's words become "cesspool".
   `where` The arrow spans the short gap between the house front and the dot.
   `move` The arrow draws from the house toward the pump in about a second.
   `why` The term lands on the thing, and the arrow shows which way the harm ran.
5. `say` "a few feet from the well"
   `show` Nothing new.
   `where` The house, the arrow, the pump.
   `move` Holds for two seconds.
   `why` How short the arrow is, is the point; the viewer is given time to see it.
6. `say` "The dead were where that water went."
   `show` The band, arrow and tag go; the camera pulls back to the whole map, bars and the pump dot.
   `where` The map as it was at the start of the video.
   `move` The marks fade as the camera pulls back over about four seconds; it holds to the end.
   `why` The closing claim is heard over the evidence it rests on; nothing is written, so the viewer is looking at the bars, not reading.

**chosen:** Close in on the pump the map has pointed at, and find the cause beside it.
**turnedDown:** A cross-section of the street with the cesspool and the well drawn underground. It explains the leak well, but it is a second, invented picture at the end of a video that has stood on one real one.
**pace:** Steady through the handle; slow on the house and the arrow; a long hold on the whole map at the end.
**leaves:** The whole map and the pump dot. The end of the video.

<!-- end scene plan -->

## Two scenes in a row, as written

Code is shown for scenes 3 and 4 only; scenes 1, 2 and 5 were drawn the same way from their plans. Scene 2 left Snow's map (`soho`) under the voice with the brass pump dot (`pump`) on it. In this style a scene starts from what it lists: scene 3 lists the map again with the same id and place, so it carries over without a jump, and scene 4 cuts away to something new.

A highlight on a picture in this style is the style's own mark unless the line names a color or a role; with `color=highlight` it is a see-through band laid across the place.

Scene 3 narration: "Then Snow looked for the opposite: people close to the pump who stayed well. The workhouse on Poland Street held five hundred and thirty-five people. At the rate of the streets around it, more than a hundred would have died. Five did. It had its own well. Just past the pump stood a brewery with more than seventy workmen. Not one died. They were given beer, and the brewery had a well of its own. Neither had drawn water from the pump."

```scene
@0 carry enter=none
free page w=1000 h=1300
  image soho asset=snowmap w=1000 h=967 at=50,37
mark dots soho at=0.50,0.50 id=pump
camera zoom=1
@15 keep enter=draw
mark highlight soho at=0.39,0.26,0.525,0.36 color=highlight id=house
tag soho "workhouse" at=0.46,0.21 size=normal id=whtag
@33 keep enter=fade
text exp "100+" size=huge role=muted at=28,84 into=page
text expl "would have died" size=normal role=note at=28,93 into=page
@39 keep enter=pop
text died "5" size=huge role=key at=72,84 into=page
text diedl "died" size=normal role=note at=72,93 into=page
@41 keep
tag soho "own well" at=0.46,0.21 size=normal id=whtag
@52 keep enter=draw
drop exp expl house whtag
mark highlight soho at=0.54,0.405,0.635,0.465 color=highlight id=brew
tag soho "brewery" at=0.59,0.36 size=normal id=brtag
@56 keep enter=pop
text died "0" size=huge role=key at=72,84 into=page
@59 keep
tag soho "beer, own well" at=0.59,0.36 size=normal id=brtag
@72 keep
drop died diedl brtag
light pump
mark highlight soho at=0.39,0.26,0.525,0.36 color=highlight id=house
```

Scene 4 narration: "The test also runs the other way. Every day, a cart carried a bottle of water from the Broad Street pump to a widow in Hampstead, miles away, who liked its taste. She drank it on the thirty-first of August and died two days later. Her niece drank it too, went home to Islington, and died there. Neither place had any other cholera."

```scene
@0 cut
free page w=1000 h=1300
  run map london places="Broad Street:51.5133,-0.1367|Hampstead:51.5475,-0.1900|Islington:51.5362,-0.1033" notes="the pump|the widow|the niece" highlight="Broad Street" area="51.495,-0.235,51.565,-0.075" when="@0,@25,@53" w=1000 h=1000 at=50,40
camera zoom=1
@18 keep enter=draw
arrow london.dot0 -> london.dot1 id=cart
@37 keep enter=fade
text days "31 Aug → 2 Sept" size=big role=key at=50,88 into=page
@45 keep enter=draw
drop days
arrow london.dot1 -> london.dot2 id=trip
@57 keep
do pulse london.dot1
do pulse london.dot2
```

Scene 3 replaces words in place (the tag's text, the 5 that becomes 0) by writing the line again with the same id; scene 4 hands its places to the piece by name and points with arrows between the piece's own parts.
