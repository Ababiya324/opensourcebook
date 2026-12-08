# Planning how a video teaches

Open this before `plan_video`. The teaching guide says what a viewer needs; this page is how to turn that into a plan, first for the whole video and then for each scene, before anything is drawn. A scene follows its plan closely, so a plan with no teaching in it gives a scene with none. The plan is where the teaching is decided.

A plan is a guide, not a contract. Send `plan_video` or `plan_scene` again whenever the frames, the voice's real pace or a better idea show the plan was wrong.

Every pair below is one example among many, on a topic unrelated to yours. Take the thinking, not the case.

For a whole video planned and then drawn, open the make-a-video skill's `references/examples.md`. A slice there shows a whole-video plan, every scene's plan, and the code for two of its scenes; the other scenes were drawn the same way. It is one example among many, not a template.

## What is happening in the viewer's head

Thirteen things a plan decides. Each has the plain idea first, then the name researchers and animators give it, a moment that missed it beside the same moment done right, and the question to ask for the whole video and inside a scene. Not every one decides something in every scene. Across the whole video, each should have been asked.

**They cannot follow a part they have not met.** A name that arrives while it is already being used is noise (pre-training).
*Missed:* a heat pump video says "the compressor raises the pressure" over a loop with four unlabelled blobs. *Right:* the loop is drawn first and each of its four parts is named as it lights; only then does anything flow.
Video: which parts and words does the viewer need, and in which scene does each one arrive, before the scene that uses it? Scene: is everything this step acts on already on screen and named?

**One case done fully teaches the move; the rest only need to confirm it.** (worked example, then fading)
*Missed:* three dot products appear at once as finished numbers. *Right:* the first pair of rows is lined up, each matching pair of entries multiplied where the viewer can watch, the products merged into one sum; the second goes in one phrase, the third with "and the last the same way".
Video: which is the one case shown in full, and where do the repeats go? Scene: which step is the slow one, and what do the later ones drop?

**A real instance gives the general form something to stick to.** (concreteness fading)
*Missed:* a compound interest video opens on the formula. *Right:* 100 becomes 105, then 110.25; the viewer sees the extra 0.25 is interest on interest; the formula is written last, each symbol landing on the number it stands for.
Video: what is the concrete case, and in which scene does the general form take over? Scene: is this step still the case, or already the rule?

**A person takes in one new thing, then needs it to settle.** (segmenting)
*Missed:* one scene carries how a vaccine is made, how it enters a cell and how the body answers. *Right:* three scenes, each ending on a picture the next one starts from.
Video: what is the one new idea of each scene? If a scene has two, it is two scenes. Scene: what is the one thing each step adds?

**Words and picture are joined only when they happen together.** A change before its word is unexplained; a change after it is late (temporal contiguity).
*Missed:* the tide rises on screen two seconds before the voice says the moon pulls it. *Right:* the water swells on the word "pulls".
Video: nothing to decide. Scene: for each change, which spoken word starts it?

**The eye should not have to travel to find what a word names.** (spatial contiguity)
*Missed:* a bridge with a legend in the corner: red for tension, blue for compression. *Right:* "tension" is written along the cable itself as the cable turns red.
Video: nothing to decide. Scene: where does each label sit, and is it on or against its thing?

**Emphasis works only while it is rare.** If everything is marked, nothing is (signaling).
*Missed:* every heading and every term underlined. *Right:* the board is quiet; when the voice reaches the one number that changes the answer, that number alone lights and the rest dims.
Video: what is the one thing in each scene that must be noticed? Scene: at this step, what is lit, and what steps back?

**Everything on screen is something to process.** What does not teach still costs (coherence).
*Missed:* a scene on how a lock lifts a boat also shows gulls, clouds drifting and a waving figure. *Right:* two gates, the water, the boat.
Video: what true and interesting thing is left out, because this viewer does not need it yet? Scene: what on screen would not be missed?

**Reading and listening to the same sentence compete.** The captions already carry the narration (redundancy).
*Missed:* the voice says "the heart has four chambers" while those words are written out in the picture. *Right:* four chambers are drawn and counted; the only writing is each chamber's name.
Video: nothing to decide. Scene: is every word in the picture a label, a number or a term to keep, and not the sentence being spoken?

**Working memory is small and empties as the video moves on.** (cognitive load)
*Missed:* a diagram of five servers appears whole, with twelve labels. *Right:* one server and its log; a second arrives when the voice needs it; what the last step finished is made smaller or cleared.
Video: what must the viewer still be holding when scene four starts, and is it on screen or long gone? Scene: how many things are new at once, and what leaves to make room?

**The same idea can be shown many ways, and most of them only name it.** (choice of representation)
*Missed:* five quarters shown as a box with "5/4" in it. *Right:* a bar cut in four, all four filled, and a fifth piece of the same size beside it.
Video: what does the viewer need to *see happen* for the main idea, and which picture lets them? Scene: which way was chosen, and which was turned down and why?

**Time belongs where the difficulty is.** An even pace is too fast for the hard part and too slow for the easy one (pacing).
*Missed:* ten seconds on what a list is, two on why the sort ends. *Right:* the list in a phrase; the swap that matters with its own sentence and a pause.
Video: which scene is the hard one, and does it get the most time? Scene: where is it slow, where does it speed up, where does the voice wait for the picture?

**The eye goes to whatever moves, and reads nothing that is moving.** (staging and timing)
*Missed:* a chart's bars grow while its axis labels are still fading in. *Right:* axes and labels land and hold; then one bar grows, alone.
Video: nothing to decide. Scene: for each motion, is the frame still first, is it the only thing moving, and does its result stay long enough to read?

## Planning the whole video (`plan_video`)

The video plan is the route. It is written before any scene is thought about, and every scene plan is checked against it. Each field is a question about the viewer; answer it in full sentences, with as much as the answer needs.

**`viewer`: who is watching and what they already have.** Everything else is measured from here. Take it from what the request says the viewer knows and from the sources. Unless told otherwise, they are new to everything inside this video's scope and have what came before it; a later video in a series does not teach the earlier ones again. Name what they have, and name what they do not.
*Weak:* "a general audience." Nothing can be decided from it. *Real:* "has watched a kettle boil and knows steam is hot water as a gas; has never heard 'pressure' used as a quantity, and does not know a liquid can boil without being heated."

**`goal`: what they can see or do at the end** that they could not at the start. One thing, said as something the viewer could do or explain, so the video can be checked against it.
*Weak:* "understands heat pumps." *Real:* "can say why the pipe outside is colder than the winter air, and why that is the whole trick."

**`path`: how the ideas build.** This is where the teaching of the whole video is decided, so it is the longest field. Say: the concrete case the video stands on, and what in it is real (the numbers, the object, the story); the order ideas arrive in, and why that order; the one case that is done slowly and whole, and which scene holds it; what goes faster after it because the viewer has seen the move; where the general form or the name takes over from the case; and each new term in the order it arrives, with the scene that shows the thing before the scene that uses the word.
*Weak:* "introduce the parts, explain the cycle, summarise." True of any video. *Real:* "stands on one loop with four parts and one blob of fluid followed round it. Scene 1 draws the loop and names the parts as each lights, nothing flowing. Scene 2 follows the blob through the valve slowly: pressure drops, it turns cold, colder than the air, so heat flows in; this is the full case and gets the most time. Scene 3 takes the compressor in half the time, as the same move run backwards. 'Refrigerant' arrives in scene 2, after the blob has been watched; 'evaporate' in scene 2 on the moment it happens; no other terms."

**`leftOut`: what is left out, and why this viewer does not need it yet.** True and interesting things cost attention too. Naming them here is what keeps them out of scene four.
*Weak:* "advanced details." *Real:* "defrost cycles, the efficiency figure, and what the fluid is made of. Each is a second idea, and none is needed to see why the outside pipe is cold."

**`carries`: what stays or returns across scenes.** A drawing that stays and grows, a number that comes back, a color or a mark that keeps one meaning from first frame to last. This is what makes five scenes one video, and what lets a later scene be short.
*Weak:* "consistent style." *Real:* "the loop never moves or resizes; the blob is the only thing that travels; blue always means colder than the air and red hotter, and nothing else is ever blue or red."

**`scenes`, in order.** Each has `idea`, the one new thing the scene gives (if it has two, it is two scenes); `needs`, what it uses from earlier scenes; and `newTerms`, the words first used in it. Read the list as the viewer: if a scene needs something no earlier scene gave, the order is wrong or a scene is missing. If two scenes give the same thing, one goes. If a term is in `newTerms` of a scene whose `idea` does not show the thing it names, it arrives too early.

## Planning one scene (`plan_scene`)

A scene plan is written so that someone else could draw the scene from it without asking you anything: what is there, where, how big, what it does, when, and what for. Each scene is planned in its own call, so there is room to do it properly. One step for every change the viewer sees. A scene that only places two things has two or three steps; the hard scene of a video, the one with the worked case, often has eight or more. A scene plan that fits in a short paragraph has not decided where anything sits or how anything moves, and those are then decided by accident while drawing.

**`opens`: what is on screen at the first frame.** What the last scene left, thing by thing, or that the board is empty. A scene that starts from a full board draws differently from one that starts from nothing, and the steps below can only say "beside" and "under" if what is already there has been said.

**`steps`: every change the viewer sees, in the order they see it.** Each step has five parts, and each part is a full answer.

- **`say`: the spoken words that start it.** The exact words of the narration, so picture and voice are planned together and the change lands on its word. A step with no words to start it has no reason to happen then.
- **`show`: what appears or is acted on, and what it looks like.** The thing itself, not its name: a drawn object and its parts, a row of four numbers, a label and what it says. Give its rough size against the things around it (the same width as, half as tall as, the smallest thing on the board). *Weak:* "the dot product." *Real:* "the two rows of four numbers, and between each facing pair a small times sign, the same height as the digits."
- **`where`: where it sits, relative to what is already there.** Beside, under, in line with, between, on the rim of, in the gap between the second and third rows. Never pixel numbers; those are decided when the scene is drawn. Say what it lines up with, and what it must not touch or cover. *Weak:* "in the centre." *Real:* "directly under the first row, entry under entry, with a gap as tall as one digit, so each pair to be multiplied is already one above the other."
- **`move`: how it arrives, moves or changes, and how fast.** Drawn on stroke by stroke, slides out from the thing it came from, two things merge into one, a part lights while the rest dims, it turns into something else and where that ends up. Give the speed in plain terms (over about two seconds, in a blink, the same pace as the last one, twice as fast) and say what holds still while it happens and for how long afterwards. *Weak:* "animate in." *Real:* "the two numbers slide toward each other over a second and merge into their product, which stays in the place between them; nothing else moves, and it holds for a second before the next pair."
- **`why`: why this helps the viewer at this moment.** What they would miss or get wrong if the step were done another way. Name a principle only where it decided something. *Weak:* "for clarity." *Real:* "the first pair is merged where the viewer can watch, so when the other three merge together a moment later they know what just happened to each."

Here is one complete step, from a video about levers. It is one example among many; your steps follow your scene, not this one.

> **say:** "slide the pivot toward the load"
> **show:** The pivot, a small solid triangle about a tenth of the beam's length wide, and the two thin brackets under the beam that mark its two arms: a short one from the pivot to the load, a long one from the pivot to the hand. Nothing new is drawn; the step acts on what the last two steps put there.
> **where:** The triangle sits under the beam on the ground line, a third of the way in from the load at the left end. It finishes directly under the tick at a sixth of the way, so the long bracket ends up five times the short one. The brackets sit just under the beam, above the ground line, and touch neither.
> **move:** The triangle slides left along the ground over about two seconds, easing in and out, with the beam resting on it the whole way. The two brackets stretch and shrink with it, one growing exactly as the other shortens. The load, the hand and the beam's tilt do not move. Then everything holds for a full second before the hand pushes.
> **why:** The viewer watches the short arm shorten and the long arm lengthen as one motion, so "pivot nearer the load" and "longer arm for the hand" are seen to be the same change before force is mentioned. It is the only thing moving, so there is nowhere else to look (staging).

**`chosen`: the way of showing this idea that you chose,** in a sentence or two: what the viewer watches happen.

**`turnedDown`: one way you turned down, and why.** The first picture that comes to mind is usually the one every video uses. Saying what it was and what it hides is how you know the chosen one is a choice.

**`pace`: where the scene is slow and where it speeds up.** Which step gets stillness around it, which ones run together, where the voice waits for the picture. An even pace is a sign this was not decided.

**`leaves`: what stays on screen for the next scene,** and what is cleared before the end. The next scene's `opens` is this.

A plan is not a form for the thirteen ideas above. There is no blank for each, and a line such as "signaling: highlight the important part" is true of every video and decides nothing. The fields here are about the scene: what is seen, where, how it moves, why. The thirteen are what you think with while filling them.

After the last scene is planned, the plans come back together. Read them once, start to finish, as someone watching for the first time. Look for the same picture or the same move in two scenes, a part used before it is shown, a scene that only repeats, a `leaves` that does not match the next `opens`, a pace that never changes. Send again the ones that need it.

## While drawing

Each scene's plan comes back when you write it. Draw from it, and look at the frames with it beside you: does the frame at each moment show what the plan meant? When the drawing finds something better than the plan, keep the drawing and send the scene's plan again, so the scenes after it are planned against what is really there.
