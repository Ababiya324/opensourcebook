---
name: media
description: Everything an Open Sourcebook video uses besides the drawn scene - the voice and its pauses, real pictures from open archives and the web, made pictures, cut-outs, PDFs and video frames, the music and effects kit, and your own shell and files when they are on. Read it when a beat needs a picture that is not drawn, or when you work on the voice or the sound.
---

# Voice, pictures and sound

## The voice

Each beat's words are spoken as soon as you send them. With ElevenLabs on this computer, each beat is read with the beats around it as context, so the voice carries across cuts; the voice is the style's own unless the person set another. Without it, a plainer voice or estimated timing stands in, and `render` says which voice the video has.

- A beat is spoken again only when its words or pauses change.
- `[pause N]` in the narration is a silence of N seconds after that word. It is how the voice waits for the picture: the scene sees each pause as a hold (`@h1`, `@h1.end`).
- Words are timed from what was really spoken, so a picture keyed to a word arrives on that word.
- About 2.5 spoken words make a second.

## Pictures

Besides drawing, a scene can show pictures. A drawing that moves often explains best; a real picture shows what a thing, place, person, artwork or document really looks like; a made picture sets a scene or shows what can't be photographed. Mix them freely: a photo with drawn marks on it, a cut-out beside a drawn diagram.

When the person's own files are beside your folder (`../sources/`), start there. Their real figures, pages, slides and photos are the best pictures this video can show, and your own reader and shell open them directly: look at a page, crop a figure into your folder, keep it with `save_image from=work/FILE`. The figures Open Sourcebook already took out of their PDFs and decks are in `../extracted/<source>/pictures/`, each listed in that folder's `pictures.json` with its caption, page and `credit`: copy one into your folder and keep it with `source` set to its credit, and the video shows where it is from (the source and the page) under it while it is up and on the end card. The person can check it there, as they check every cite. The tools below are for what the sources don't have.

The picture tools in your tool list are the ones this computer can run now:

- `find_images` searches open archives (Wikimedia Commons, NASA, The Met, Smithsonian, the Internet Archive, Openverse): real photos, paintings, maps, diagrams and scans that may be shown with a credit.
- `web_search` finds pages anywhere on the web; `open_page` reads one, lists the pictures on it, and can take a screenshot as a phone or a desktop shows it.
- For a whole website page, use `open_page screenshot=phone|desktop fullPage=true` (`maxHeight` caps the page height, default 8000 CSS pixels; every shot is bounded to 8 million pixels). For a scrolled screen, use `scrollY` or a CSS `selector` instead. Public websites only.
- `record_website url=… seconds=2–8 view=phone|desktop` captures short website use as PNG frames (up to 5 per second) in `work/`, with frame times and an ffmpeg concat manifest. Up to 16 timed `steps` (`at` in seconds, `action`: wait, scroll, click or hover; `scrollY` or `selector` for scroll, `selector` for click/hover). It shows sample frames to keep with `save_image`; moving clips are not inserted into scenes by this tool.
- An app on the person’s computer comes from their own screen recording or screenshots added as a source. Website capture cannot open localhost or private networks.
- `video_frames` takes frames from a video file or a video page at the moments you choose.
- `read_pdf` reads a PDF's pages and can show a page or its figures as pictures.
- `generate_image` makes a picture from your words (an illustration, a scene, a character, a background, a diagram), in the video's look or any other, and can follow reference pictures so a subject stays the same across scenes.
- `cut_out` lifts one thing out of a kept picture along its edge, so it can stand on the scene's own surface, move, or sit beside drawn parts.
- `view_images` shows candidates larger; `save_image` keeps one under a name; `assets` lists what is kept.

Every search, page, frame and figure shows you pictures with ids (`c12`). A picture is worth keeping when it shows what the words say, is sharp and large enough for a phone, and carries no writing too small to read. When none is right, other words, another route, or a made picture usually are.

A kept picture is shown in any scene with `image ID asset=NAME w=… h=…` (`frame=fill` covers the frame behind everything, `frame=fit` shows all of it), and its parts can be tagged, ringed and framed like anything drawn. Pictures from elsewhere are credited under the picture while it is on screen and on the end card, for you.

## Sound

`sound` places the kit under the voice: music beds (each plays until the next cue, lowered under the voice by itself) and a few short effects on the word where something lands. The tool's own description lists every sound and the level ranges. Most moments are better silent; a bed that suits the subject can carry the whole video; an effect marks a reveal or a result landing rather than every entrance; nothing should swell over a key line. The final mix is mastered to a steady loudness, which `render` reports.

## Your own tools, when they are on

What your own tools can do in this video's own folder (your current folder, which the picture tools call `work/`) is said in your instructions, under "Your folder". With your file tools only, you can read the skills there as files and keep notes and drafts beside them. With your shell and the web too, you can read and write freely there and reach the web, and write nowhere else on this computer. Where the person's real files are linked beside your folder (`../sources/`), they are yours to open and work on, not only what was read from them. Those are for what the tools above don't do: download a file, crop, combine or retouch pictures (ffmpeg, sips, ImageMagick, Python when installed), draw a chart or a map from real numbers with a script, trace a picture into outlines, take a dataset apart, try code before it goes into a scene program. `save_image from=work/FILE` keeps a picture you made or fetched there (say where it came from in `source`, so it is credited). Everything in the video still goes in through Open Sourcebook's tools: write_beat, sound, render, finish.

The skills themselves are in `skills/` in that folder, as files.

## Inspecting and preparing sources with `osb`

With your shell on, `osb` is on PATH. Each command prints JSON; failures print JSON to stderr and exit nonzero. `--json FILE` also saves the report. Outputs stay where you name them, usually in your current folder. `SCENES_DISABLE=toolkit` (or `all`) turns the command off.

- `osb pdf info SOURCE.pdf` lists page sizes. `pdf text SOURCE.pdf --pages 1,3-5` gives text, its transform, width and height in PDF points. `--ocr` reads a scanned page when it has no text, keeping the OCR result separate from source text. `pdf images SOURCE.pdf --page 2` lists embedded images; `--out figures` extracts them.
- `osb pdf render SOURCE.pdf --page 2 --out page.png` renders a page; `pdf pages SOURCE.pdf --pages 1-3 --out pages` writes several into a folder. `--scale 2` or `--dpi 144` sets resolution. `--crop x,y,w,h` crops rendered pixels; add `--normalized` for fractions of page width and height. Without a scale the standard page render is up to 1600 pixels wide (at most 4×).
- `osb img info IMAGE` reports dimensions, format, channels and alpha. `img crop IMAGE --crop x,y,w,h --out figure.png` crops pixels (`--normalized` uses fractions). `img trim IMAGE --threshold 10 --out clean.png`, `img resize IMAGE --width 800 --height 600 --out small.png` (fits inside), `img sharpen IMAGE --sigma 1 --out sharp.png` prepare PNGs. `img combine A B --direction vertical --out combined.png` stacks images; the default is horizontal, with transparent background (`--background COLOR` changes it).
- `osb img palette IMAGE --colors 8` reports frequent quantized colors and fractions, ignoring transparent pixels. `img ocr IMAGE --lang eng` reads writing with confidence and block positions in image pixels. OCR downloads language data on first use; `--cache DIR` names a writable cache (the working folder by default).
- `osb img trace FIGURE --colors 8 --simplify 8 --out figure.svg` traces outlines, optionally after `--crop`. Higher `--simplify` drops more small paths. It also writes `figure.svg.json` (`--paths FILE` changes that): width, height, and closed polyline paths with color, hole flag and `[x,y]` points in image pixels. These are boundary outlines, not centerlines; use points with the scene engine's path drawing and preserve holes when rebuilding a filled figure.
- `osb chart render SPEC.json --out chart.svg --png chart.png` lays out Vega-Lite JSON; Vega JSON is recognized by its schema or `--vega`. `chart layout` is an alias. `osb chart render --data '[2,5,3]' --mark line --width 640 --height 400 --out chart.png` draws numbers directly. A PNG output uses SVG rasterization.

`osb --help` lists commands and flags. Keep figures grounded in their source, inspect the output, then keep an image through `save_image from=work/FILE` with its source credit.


## Rebuild figures as moving parts

For charts, plots, diagrams and flows, crop the relevant figure with `osb pdf render --crop` or `osb img crop`, then rebuild its structure as vectors. Start with `osb img rebuild crop.png --simplify 1 --out figure.json`. Tracing follows boundaries, keeps holes, removes the dominant border surface and simplifies polylines; it does not recover the meaning of labels or numerical data. Inspect the result against the source, name important paths and groups, and replace traced lettering with readable labels. A larger `--simplify` removes more detail. If the trace is too busy, crop smaller parts or rebuild from the source numbers.

For numbers, use `osb chart rebuild data.json --out figure.json` (also `osb img rebuild --data 'JSON'`). The input has `width`, `height`, optional `bars: [{id,value,label}]`, `lines: [{id,points:[[x,y],…]}]`, `axes: {x,y}`, or diagram `nodes: [{id,x,y,width,height,label}]` and `flows: [{id,from,to}]`. Chart series share a zero-inclusive vertical domain; diagram coordinates are figure pixels. Parts may name a role and a group. Labels can be supplied as `{id,x,y,text,role,size}`. Keep the source's units and values.

The output is `{width,height,paths,labels}`. Paths contain `{id,points:[x,y,…],closed,fill,role,group}`; labels contain `{id,x,y,text,role,group}`. Read the JSON and place it in `figure f spec={…}` (or inline `width=… height=… paths=[…] labels=[…]`). An integration with preloaded JSON assets can use `figure f asset=NAME`. The figure takes the active style's inks and fonts. Address parts as `f.path.ID`, `f.label.ID` or `f.group.ID`; draw a curve with a `drawn` track, build up a group, lift out a part, morph a path, or point at its label while explaining it. This makes the actual relationship move; pasting a screenshot and circling it is no longer the default for figures. `SCENES_DISABLE=rebuiltFigures` disables rebuilding and the figure kit.

Keep real photographs of a person, place, artwork or physical scene as real images, with source credit. Their appearance is evidence; a vector reconstruction would lose it.
