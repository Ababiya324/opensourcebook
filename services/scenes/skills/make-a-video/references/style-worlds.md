# Style worlds

A style is not a color palette painted onto the same video. Every style is a world with its own kind of space, its own way beats connect, its own transforms, pointing, camera feel, pacing, writing density, sound and visual balance.

Each style file can declare a `design.world` block. Code reads it generically — no engine module assumes a style by name — and when `design.world` is present, its fields describe how scenes in that world behave.

## What makes up a world

- **Space (`space`)**: what the frame represents and how things inhabit it.
  - `canvas` — one continuous surface that grows as the explanation unfolds, like a wall-sized board.
  - `drafting` — a measured technical sheet with construction lines, dimension callouts and assembled parts.
  - `stage` / `vector` — a clean modern motion-graphics plane where flat geometric subjects enter, reshape and hand off.
  - `editorial` — a dark screening frame built around real archive photographs and footage, with sparse annotations on top.
  - `slate`, `panel`, `sheet` — other dedicated surfaces a style can declare for chalkboards, framed panels or paper sheets.

- **Beat-to-beat continuity (`transition`)**:
  - `continuous` (often with `neverCut: true`) keeps everything on one unbroken surface: the camera moves to the next area instead of hard-cutting away.
  - `carry` carries matching ids across a beat boundary so subjects morph, relocate or reframe into the next thought, while allowing clean cuts when the subject truly shifts.
  - `cut` steps cleanly between self-contained views or archival frames (often paired with the style's dip or cut transition).

- **Drawing defaults (`kindDefaults`, optional)**: a map from registered kind to scalar data settings. These are applied before kit expansion when style worlds are enabled; explicit scene data wins, including `false` and `0`. They choose the world's normal materials, stroke, hidden edges and technical lettering without fixing a composition.

- **Toolkit (`toolkit`, optional)**: what the world is built to draw and move, as a few entries, each a `does` (one line on what the move does) and a `write` (a snippet of the scene language that builds as written; one with no `@` state of its own builds on the snippet above it). The video agent is given the whole toolkit of its video's style in its instructions and in about_video's answer, so it lists the moves that matter, in at most 1,400 bytes.

- **Preferred transforms (`transforms`)**: which visual changes belong in this world instead of fading out and back in — for example drawing on and erasing/redrawing on a board (`drawOn`, `eraseAndRedraw`, `liftOut`), assembling and exploding parts on a drafting sheet (`buildUp`, `takeApart`, `unfold`, `growFrom`), reshaping flat vectors (`morph`, `split`, `merge`), or pulling out details and updating annotations in place (`liftOut`, `replaceInPlace`).

- **Pointing (`pointing`)**: how the world directs the viewer's eye when the narration names a part (`do point`):
  - `label` / `redraw` — write a callout or trace over the shape in marker.
  - `pullout` — lift a magnified crisp copy beside the main diagram.
  - `react` — the subject itself grows slightly, lifts and shifts into the accent color.
  - `zoom` / `dim` — push the camera into a detail or step the surrounding elements back.

- **Camera feel (`camera`)**: how the frame moves — `travel` across a growing board (with `endPullback: true` to reveal the whole board at the finish), `step` or `orbit` between measured technical views, `snappy` framing for flat motion graphics, or unhurried `glide` pushes over real photographs. Settings like `minZoomGain`, `holdFrames`, `zoomGapFrames`, `maxZoom` and `moveFrames` keep camera motion purposeful rather than restless.

- **Pacing (`pacing`)**: how long a settled moment holds (`holdFrames`), how many independent things move at once (`maxConcurrent`), and the overall `cadence` (`steady`, `snappy`, `deliberate`).

- **On-screen text (`text`)**: how many words fit on one frame (`maxWordsPerFrame`), the visual separation between title and body (`titleRatio`), and whether kinetic keyword callouts belong in this world (`keywords.show`, `keywords.maxPerScene`).

- **Sound (`sound`)**: the music beds (`beds`) and short audio cues (`cues`) that match the world's weight, and whether effects stay `sparse`.

- **Measurable balance (`rules`)**: concrete proportions that keep a frame true to the world on a phone screen:
  - `lineWeight`: minimum and maximum stroke widths and the contrast between primary and secondary strokes (`boldThinRatio`).
  - `fullness`: maximum distinct items on screen at once (`maxItems`) and minimum open breathing room (`minEmptyShare`).
  - `pacingMinHoldFrames`: the shortest hold before moving on.
  - `titleLabelRatio`: minimum size ratio between a title and a small diagram label.
  - `maxAccentShare`: how much of the frame the accent color may claim before it stops drawing the eye.

## How the four flagship worlds contrast

These four worlds illustrate how the same dimensions produce genuinely different videos:

- **Whiteboard** (`canvas`, `continuous` with `neverCut: true`): marker lines on one growing board. Prefers `drawOn`, `morph`, `eraseAndRedraw` and `liftOut`, points with `label` callouts, travels between areas with a final `endPullback`, holds steadily (`24` frames) with generous open space (`35%` empty), and allows brief keyword lettering.
- **Blueprint** (`drafting`, `carry` between views): a substantial 2.5D drafting world. Reach for the isometric kit: `iso` for shaded assemblies with hidden edges and slotted fasteners, `cutaway` for a hatched wall section around a visible core, `leader` for upright monospaced callouts that automatically move clear of visible outlines and other text while their terminals stay on the part, `conduit` for a travelling signal. The world supplies those drawing defaults; each node can override them. An outline slab rarely explains a part: choose geometry from the source, reveal its interior, or use an extruded `profile` for its real silhouette. Separate a stack with `do explode axis=z trace=1`, extend `do dimension` witness lines, magnify a section with `do point`, then `do reassemble` into exactly the same seats. Use `do sweep` to move the section through the cavity. The automatic camera stays head-on, so a flat cross-section or chart reads crisply; for a 3D or isometric part, an authored turn (`camera m yaw=20 orbit=25`) reveals its depth before the final flat architectural overview. Keep sheet headings, callouts and the title block `screen=1` during a turned view so their text stays upright; technical lettering can use `font=mono size=40` or larger while ordinary body text stays condensed and readable. Fill the sheet with useful views and source-backed annotations, reserving the lower strip for a title block (view, units, scale if known); never invent dimensions for decoration. Sparse mechanical cues mark separations and seats.
- **Flat illustrated** (`stage`, `cut` by default with `@0 carry` when beats share a subject): crisp zero-wobble vector shapes on warm ivory with idea-led `program` motion and composition. Prefers `morph`, `split`, `merge`, `growFrom` and `buildUp`, points with `react` so shapes respond directly, offers optional `backdrop depth`, keeps camera drift off (`0`), lets each video choose its rhythm (`holdFrames: 14`, no fixed cadence), leaves room to breathe (`30%` empty), and holds accent to `16%`.
- **Documentary** (`editorial`, `cut` between archival frames): real photographs and footage shown large on a dark screen with yellow marker notes. Prefers `liftOut`, `replaceInPlace` and `drawOn`, points with camera `zoom` into the real image, glides unhurriedly with long holds (`36` frames, `deliberate` cadence), keeps on-screen text sparse (`<= 10` words), and holds accent marks to a narrow share (`12%`).

When adding or tuning another style, define its own `design.world` from what that medium physically does rather than copying another style's numbers.
