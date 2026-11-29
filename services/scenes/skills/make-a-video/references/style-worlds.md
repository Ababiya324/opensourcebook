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
- **Blueprint** (`drafting`, `carry` between views): precise gridded engineering sheets with high line-weight contrast (`3x` bold-to-thin). Prefers `buildUp`, `takeApart`, `unfold` and `growFrom`, points with magnified `pullout` details in yellow accent, steps cleanly between views, keeps kinetic keywords off in favor of crisp labels, and uses sparse mechanical cues.
- **Flat illustrated** (`stage`, `carry` with clean cuts on topic shifts): crisp zero-wobble vector shapes on cream. Prefers `morph`, `split`, `merge`, `growFrom` and `buildUp`, points with `react` so shapes respond directly, uses `snappy` camera and pacing (`14` frames), generous empty space (`40%`), and disciplined accent restraint.
- **Documentary** (`editorial`, `cut` between archival frames): real photographs and footage shown large on a dark screen with yellow marker notes. Prefers `liftOut`, `replaceInPlace` and `drawOn`, points with camera `zoom` into the real image, glides unhurriedly with long holds (`36` frames, `deliberate` cadence), keeps on-screen text sparse (`<= 10` words), and holds accent marks to a narrow share (`12%`).

When adding or tuning another style, define its own `design.world` from what that medium physically does rather than copying another style's numbers.
