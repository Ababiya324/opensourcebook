# Visual composition: from the shape of an idea to the shape of the frame

Open this when a beat is about to be drawn and "what does this look like?" has no answer yet. It is a handbook of mechanisms, not templates: every example below is one way an idea's shape became a layout. Take the reasoning, not the picture, and let the idea in front of you decide.

## 1. Idea shape to spatial structure

First name the shape of the relationship in plain words, then pick the structure that makes that shape visible without a caption.

| The idea is... | It wants... | Why it works |
| --- | --- | --- |
| Everything relates to everything (all-to-all, a web of influence) | A radial web: nodes around a ring or spread by spring layout, links drawn as lines whose thickness is their weight | The eye reads density and strength of links at once; no box has to say "connected" |
| Something is used up, lost or filled (a budget, a tank, a share) | A draining vessel: one container whose fill level is the quantity, with a visible drop line at the loss | A volume is felt instantly; a percentage has to be decoded |
| One mechanism with stages (a process, a reaction, a pipeline) | A single morphing subject: one object that changes form in place, each stage a new state of the same thing | The viewer never has to match box 2 to box 3; identity carries the argument |
| Two things against each other (before and after, this versus that, two readings) | A split axis: a hard divider, mirrored structure on both sides, the difference animated across the seam | Sameness in structure makes the one difference loud |
| Size, scale or magnitude (a number that should shock) | A kinetic scale poster: the number huge and counting, with a tiny comparison object beside it that makes the size felt | Scale is relative; show the thing it is relative to |
| Nested or hidden structure (layers, depth, what is inside) | A layered cross-section: stacked bands cut open, one band lifted out at a time | Depth is spatial; use depth |
| Movement through space or time (a route, a history, a spread) | A traveling map: one long surface the camera moves along, the path drawn as the voice reaches each place | Progress is seen as distance covered |
| A cause that feeds back on itself (a loop, a cycle, a reinforcing effect) | A closed path with a traveling marker, and the loop's gain shown by the marker growing or speeding each lap | Repetition becomes a visible change per lap |
| A ranking or ordering | Aligned bars or stacked tokens that sort themselves on screen, the mover highlighted | Order is demonstrated by reordering |
| A sentence, a quote, a definition | Typography as the picture: words sized and placed by stress, the key phrase swept with the accent | The language is the subject; do not decorate it |

When two shapes compete, choose the one that carries the beat's *turn* (the part the narration slows down for), and let the other become a small supporting mark.

## 2. The "as if you pause" frame check

Pause any frame mentally. It should survive as a poster:

- **One focal anchor.** One thing is biggest and brightest. Everything else steps back in size, weight or opacity. If two things compete, shrink one.
- **Hierarchy by size and weight, not by boxes.** Primary stroke bold, secondary at about half, background marks at a third. A bold-to-thin ratio of at least 2:1 reads on a phone; equal strokes read as noise.
- **Negative space is a design element.** Aim for a third of the frame empty. Crowding is the most common fault; more items per frame is rarely the fix, more beats is.
- **Vary the anchor from beat to beat.** If beat 2's focal point sat left of center and high, beat 3's sits right and low, or fills the frame. Three consecutive centered subjects feel like a slide deck.
- **Phone legibility.** Text at the narrow side's twelfth or larger, strokes thick enough to survive a small screen, contrast between ink and surface well above a bare pass.
- **No line crosses a label.** Route connectors around text, end them at a label's edge, or move the label. A line through a word makes both unreadable.
- **Labels sit beside the stroke they name,** not at a distance joined by a leader, unless the leader is the point.
- **Use the tall frame.** Stack along the long axis, travel along it, let tall things be tall. Do not shrink a wide layout into the middle.
- **Safe margins.** Keep important marks inside the frame's central area; the edges are where phones crop and chrome overlaps.
- **Settle, then hold.** Motion lands, then rests long enough to be read; the turn gets the longest rest.

## 3. Continuity and choreography

The strongest videos keep the *same objects* across thoughts, so the viewer feels one idea developing instead of five separate slides. Reuse ids; do not redraw what already exists.

- **`@0 carry`.** Start a beat with `@0 carry move=24` and reuse the previous beat's ids: elements keep their geometry and color, then travel into the new arrangement. Use `@0 cut` only when the subject truly changes.
- **Lift out (`do lift-out`).** A part rises from its figure, scales up and layers above: use it when the narration zooms in on a component, then let the rest of the figure stay quietly behind it.
- **Unfold (`do unfold`).** A group's children spread out from their container into a new layout: a compact object opens into its parts, a folded idea becomes a list.
- **Split and merge (`do split`, `do merge`).** One thing becomes two (a quantity divided, a group separated) or two become one (a combination, a reconciliation). Keep the pieces visibly continuous with what they came from.
- **Build up and take apart (`do build-up`, `do take-apart`).** Assemble a subject from its parts so the viewer sees how it is made; separate it to show what it is made of. Gap and spread control how far and how quickly the parts move.
- **Explode and reassemble.** An exploded view is `take-apart` with a generous spread, held while each part is named, then `build-up` to close the thought. Order the parts by the narration, not by their z-order.
- **Replace in place (`do replace-in-place`).** Swap one label, number or state for another in the same spot, so attention stays and only the content changes. Ideal for a quantity that updates or a term that is renamed.
- **Erase and redraw (`do erase-and-redraw`).** A mark is wiped and redrawn changed: a line corrected, a curve adjusted, a diagram revised. Use it for a change the narration frames as a correction.
- **Grow from (`do grow-from`).** A new subject emerges out of an existing anchor, so cause and effect are physically joined.
- **Dimension and measure.** In a measured, technical space, draw callout lines with end ticks and a value, then animate the value to show what changes; the callout is the explanation.
- **Point (`do point`).** When the narration names a part, direct the eye with the world's own pointing (callout, magnified copy, the part reacting, a dim of everything else). Do not add a second pointer on top.

Choreography rules that hold in every world:

1. Move one idea at a time; concurrent motion splits attention.
2. Stagger arrivals by the words that name them, never all at once.
3. Match physical motion to the idea: weight falls, quantities grow, loops return, branches fork.
4. Slow down at the turn; speed up only for what is obvious.
5. Finish every beat on a state worth pausing on.

### Rebuilt figures and real photographs

- A diagram from a source (a chart, a labeled drawing) is **rebuilt as a vector `figure`**: its paths and labels become named parts the beat can draw, point at, lift out or transform. Do not paste a flat screenshot onto a card.
- A **real photograph or footage** stays a photograph when its realness is the point (a place, a person, an artifact). Annotate lightly on top, move the camera over it, and keep text sparse.
- When a figure and a photograph appear together, let one be the subject and the other the evidence.

## 4. How each kind of world composes differently

Worlds are read from `design.world` (see `references/style-worlds.md`). The same idea changes shape with its space:

- **A continuous traveling canvas** (`canvas`): everything lives on one surface that grows. Plan the surface as a map: where does the beat's area sit relative to the last one? The camera travels there; nothing cuts. Leave generous open board, and finish with a pullback so the whole becomes visible.
- **A drafting world** (`drafting`): a measured sheet viewed in steps. Think in assemblies: parts, a construction line behind each, dimension callouts, a magnified detail beside the main view. Use `iso` assemblies and `cutaway` sections rather than empty outline slabs: shaded faces, hidden edges, fasteners and hatching make the structure legible. `leader` callouts, `conduit` signals and a compact title block give the sheet purpose. Keep annotations in screen space when orbiting geometry. Cross-sections and exploded views belong here. High stroke contrast between outlines and construction lines.
- **An editorial documentary world** (`editorial`): real images are large and dominant, in a dark frame. The idea is carried by cropping, camera push, one marker annotation and sparse text. Compose by what the photograph leaves empty. Cut between frames; glide within them.
- **A snappy vector stage** (`stage`/`vector`): flat geometric subjects enter, reshape and hand off on a clean plane. Think in morphs: a circle becomes a bar becomes a pie slice. Decisive motion, generous space, disciplined accent. Cut between topic shifts, carry within a thought.

If a style declares something else, read its `design.world` and write for what that medium physically does.

## 5. Taking a piece apart

A shelf piece is a set of parts with ids, not a finished scene. The workflow:

1. **Find it.** `find_piece` with `want` returns candidates with pictures; pick by looking. If none fit, design directly from the idea.
2. **Open it.** `find_piece` with `name` returns the piece's settings, a built scene, a **Building-block anatomy** and its program. The anatomy lists its addressable parts (a `*` means a numbered family such as `item*`), the helpers it uses, the settings that bend it and whether it follows the voice.
3. **Decide what the idea needs.** Keep the parts that carry the idea. Strip the rest: delete the calls that draw them, or give them `opacity: 0` and never reveal them.
4. **Adapt.** Define your own program from its source before the first state: rename it, change defaults, recolor roles, resize to a smaller box (`w=` `h=`), swap its arrival motion.
5. **Target parts.** A part with an id can be pointed at, lifted out, split, merged, replaced in place, or taken apart by a state: `@N do lift-out part-id`. Keep ids stable across beats so `@0 carry` reuses them.
6. **Combine.** Two blocks can share a frame: run each in its own box, or copy the parts of one into the other's program. Decide a single focal anchor before combining.
7. **Save what generalizes.** If the program comes out good and general, `save_piece` keeps it, with settings for what varies.

Smells that mean the block is being used as a template: the result looks like the shelf's picture; every beat uses the same block; the labels are the only thing that changed. Redesign from the idea.

## 6. A last check before writing a beat

- What is the idea's shape (section 1) and what structure shows it?
- What is the single focal anchor, and where is it different from the last beat?
- Which objects carry over from the previous beat, and which verb moves them?
- Where is the turn, and does motion slow there?
- Would the frame survive as a still on a phone screen?

If any answer is "the default", reconsider before drawing.
