# Third-party software and fonts

Open Sourcebook's own code is under the MIT licence (`LICENSE`). That licence covers what was written for Open Sourcebook and nothing else: the fonts, the map data, the logos and every dependency keep their own terms. This page lists the notable things Open Sourcebook ships in the repo or installs as a dependency, with their licences. It is a guide, not a full list: each package's own licence is the authority, and `npm ls` in a program's folder shows the rest.

## Remotion (videos)

`services/scenes` draws and renders videos with Remotion (`remotion`, `@remotion/bundler`, `@remotion/renderer`). Remotion is **not** under the MIT licence. It has its own licence with two tiers:

- Free for an individual, for a non-profit or not-for-profit organisation, for a for-profit organisation of up to 3 employees, and for anyone evaluating it and not yet using it commercially.
- A for-profit organisation larger than that needs a Remotion company licence to use it, which includes running Open Sourcebook to make videos.

Open Sourcebook being open source does not change this. The terms are Remotion's and can change; read them in [Remotion's licence](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md) (also in `services/scenes/node_modules/remotion/LICENSE.md` after install). Remotion's code is not copied into this repo; it is installed from npm.

## Fonts shipped in the repo

Every font a video uses is in `services/scenes/fonts/`, one folder per family, so a video looks the same on any computer. The fonts are not covered by `LICENSE`: all are under the SIL Open Font License 1.1, except Permanent Marker, which is under the Apache License 2.0. Each folder keeps its licence text (`OFL.txt`, or `LICENSE.txt` for Permanent Marker) unchanged beside the files, and a `font.json` naming the family and where it came from. The full list, with the styles that use each, is in `services/scenes/fonts/README.md`.

Archivo Black, Bangers, Barlow, Barlow Condensed, Baskervville, Cabin Sketch, Caveat Brush, Comic Neue, JetBrains Mono, Jost, Libre Caslon Display, Mulish, Patrick Hand and PT Mono (SIL Open Font License 1.1), Permanent Marker (Apache License 2.0), and a cut-down set of Noto Sans, Noto Sans Math and Noto Sans Symbols 2 (`fallback/`, with each one's licence text beside it). The files are taken from the Google Fonts repository; the fallback faces are subsets of the Noto fonts.

The web app also installs Inter through `@fontsource-variable/inter` (SIL Open Font License 1.1).

## Logos

The agent and model-maker logos in `services/agent-connector/src/agents/marks.ts` are each brand's own mark as [Simple Icons](https://simpleicons.org/) draws it (CC0 for the drawing; the trademark stays its owner's), shown unchanged only to say whose agent or model it is. Cursor's is Simple Icons' `cursor` (from cursor.com/brand), GitHub Copilot's is its `githubcopilot` (GitHub's Primer octicon `copilot-24`, MIT), Google's models and Gemini CLI carry Gemini's spark, its `googlegemini`, Mistral's models and Mistral Vibe its `mistralai`, and Alibaba's models and Qwen Code Qwen's `qwen`, all from Simple Icons 16.38.1; OpenAI's is from its 15.x release. Antigravity's, which Simple Icons does not have, is `antigravity` from [LobeHub Icons](https://github.com/lobehub/lobe-icons) 1.105.0 (`@lobehub/icons-static-svg`, MIT), unchanged. A mark whose owner asks Open Sourcebook not to show it goes back to a plain tile with initials.

## Map data

The map piece (`services/scenes/pieces/map/data.json`) draws countries and cities from [Natural Earth](https://www.naturalearthdata.com/), which is in the public domain. Where it came from, what was changed and a note on disputed borders are in `services/scenes/pieces/map/DATA.md`.

## Dependencies by program

Licences as published by each package when this page was written.

| Program | Package | Licence | Used for |
|---|---|---|---|
| scenes | `remotion`, `@remotion/*` | Remotion licence (above) | Rendering videos |
| scenes | `react`, `react-dom` | MIT | Drawing frames |
| scenes | `katex` | MIT | Maths on screen |
| scenes | `@napi-rs/canvas` | MIT | Measuring text |
| scenes | `unpdf` | MIT | Reading a PDF for the video agent |
| scenes | `sharp` | Apache-2.0 | Preparing pictures and turning chart SVG into PNG |
| scenes | `@img/sharp-libvips-*` (through `sharp`) | LGPL-3.0-or-later | Unchanged libvips image runtime; npm keeps its licence alongside it |
| scenes | `tesseract.js`, `tesseract.js-core` | Apache-2.0 | Reading text in scans, with a WebAssembly runtime |
| scenes | `imagetracerjs` | Unlicense (public domain dedication) | Tracing figures into SVG and stroke paths |
| scenes | `vega`, `vega-lite` | BSD-3-Clause | Laying out charts as SVG, without a Cairo runtime |
| scenes | `@meta-sam/parser` | The SAM License (Meta); read it before use | Cut-outs, only when a `META_API_KEY` is set |
| engine | `@cloudflare/puppeteer` | Apache-2.0 | Reading pages |
| engine | `@mozilla/readability` | Apache-2.0 | Reading pages |
| engine | `linkedom` | ISC | Reading pages |
| engine | `unpdf` | MIT | Reading PDFs |
| web | `react`, `react-dom`, `react-router` | MIT | The app |
| web | `katex` | MIT | Maths on screen |
| web | `pdfjs-dist` (pdf.js, Mozilla) | Apache-2.0 | Drawing a PDF source's pages in the reader, loaded only when a PDF is opened |
| web | `@napi-rs/canvas` (an optional dependency of `pdfjs-dist`, for Node only) | MIT | Nothing: npm installs it, the app never loads or ships it |
| scenes | `mediabunny`, `@mediabunny/*` (through Remotion) | MPL-2.0 | Reading and writing video and sound files |
| scenes, web | `caniuse-lite` (through the build tools) | CC-BY-4.0 | Which browsers support what, at build time |
| web | `lightningcss` (through `vite`) | MPL-2.0 | Building the app's CSS |
| engine, web | `@img/sharp-libvips-*` (through `wrangler`, a build tool, not shipped) | LGPL-3.0-or-later | The local Workers runtime's image support |
| all | `typescript`, `vitest`, `vite`, `wrangler` and other build and test tools | MIT, Apache-2.0 or both, unless named above | Building and testing |

The web app's build also carries some files from `pdfjs-dist` that pdf.js reads besides itself, unchanged and each with its licence text beside it under `/pdfjs/` (`web/vite.config.ts` copies them): Adobe's character maps for PDFs whose fonts name glyphs by them (`cmaps/`, BSD-3-Clause), and the JavaScript builds of the decoders for scanned pictures in a PDF, OpenJPEG (`wasm/openjpeg_nowasm_fallback.js`, BSD-2-Clause) and PDFium's JBIG2 decoder (`wasm/jbig2_nowasm_fallback.js`, BSD-3-Clause), each with pdf.js's own wrapper (Apache-2.0). The standard fonts `pdfjs-dist` comes with are not shipped: some are Liberation fonts under the GPL-2.0 with font exceptions, and the browser's own fonts stand in for a PDF that does not embed its fonts.

Kokoro, the voice that runs on the computer (`services/scenes/voices/kokoro/`), is not part of Open Sourcebook's install: a person installs it from Settings > Voice or with `opensourcebook voice install kokoro`, into its own folder, and it runs in its own process.

| Program | Package | Licence | Used for |
|---|---|---|---|
| scenes (Kokoro, optional) | `kokoro-js` | Apache-2.0 | Running the voice |
| scenes (Kokoro, optional) | Kokoro-82M model (`onnx-community/Kokoro-82M-v1.0-ONNX-timestamped`, downloaded from Hugging Face at install) and its voices | Apache-2.0 | The voice itself and its per-sound durations |
| scenes (Kokoro, optional) | `@huggingface/transformers` | Apache-2.0 | Loading the model |
| scenes (Kokoro, optional) | `onnxruntime-node`, `onnxruntime-web` | MIT | Running the model |
| scenes (Kokoro, optional) | `phonemizer` | published as Apache-2.0, but it is eSpeak NG compiled to WebAssembly, and eSpeak NG is GPL-3.0-or-later | Turning words into sounds before the model reads them |
| scenes (Kokoro, optional) | `sharp`, `@img/sharp-libvips-*` (through `@huggingface/transformers`) | Apache-2.0; libvips LGPL-3.0-or-later | Not used by the voice |

eSpeak NG's GPL applies to that package as installed. Open Sourcebook does not ship it, copy it or link it into its own code: the person's own npm install fetches it unchanged, and Open Sourcebook talks to the voice's process only by messages. Anyone who redistributes Open Sourcebook with Kokoro installed in it should read eSpeak NG's licence first.

MPL-2.0 and LGPL-3.0 are used here as unchanged packages from npm; Open Sourcebook changes no file of theirs, so their terms ask nothing more of Open Sourcebook than to keep their licences with them, which npm does.

## Sound

`services/scenes/audio/kit/src/` holds fourteen sound files that videos can use, and `services/scenes/audio/kit.json` names each one with a description, its length and its level.

| Files | What they are | Where they come from | Licence |
|---|---|---|---|
| `engine-drone-fade.mp3`, `finger-tap.mp3`, `flip-blip.mp3`, `impact.mp3`, `number-tick.mp3`, `pop.mp3`, `sorted-chime.mp3`, `whoosh.mp3`, `wobble-beat.mp3` | Nine short effects, each under two seconds | Made for Open Sourcebook with code: tones and filtered noise, no recording and no sound generator | MIT, like the rest of the code (`LICENSE`) |
| `paper.mp3` | One short effect | `bookPlace2` from the RPG Audio pack by Kenney (kenney.nl), trimmed and levelled | CC0 (public domain): free for any use, no credit needed |
| `curious.mp3` | Music bed, 60 seconds | "Chores" by Gradoa, from opengameart.org/content/chores, first minute, levelled | CC0 (public domain) |
| `documentary.mp3` | Music bed, 60 seconds | "First Light Particles" by Yoiyami, from opengameart.org, first minute, levelled | CC0 (public domain) |
| `focus.mp3` | Music bed, 60 seconds | "Calm Currents" by HoliznaCC0, from freemusicarchive.org, first minute, levelled | CC0 (public domain) |
| `tension.mp3` | Music bed, 60 seconds | "Eyes in the Shadows" by Tsorthan Grove, from opengameart.org, first minute, levelled | CC0 (public domain) |

All fourteen are free for any use, commercial use included, with no credit needed. The makers of the public-domain ones are named here as thanks.

## The example project

`examples/eye-colour/` is the finished project Home shows on a fresh install. Its sources' text ships inside `project.json`, and its made things' files beside it. Each source's credit and licence is in that folder's `README.md`, and in short:

| What | From | Licence |
|---|---|---|
| The text of "Color vision" | Wikipedia, https://en.wikipedia.org/wiki/Color_vision, by Wikipedia's contributors | CC BY-SA 4.0 |
| The transcript of "10.7 Color Blindness" | UChicago Online on YouTube, https://www.youtube.com/watch?v=hClTN2cEppk (YouTube's automatic captions) | CC BY 3.0 |
| `source-3.pdf` and its text | Three National Eye Institute pages on colour blindness, text only, made into one PDF. Courtesy: National Eye Institute, National Institutes of Health (NEI/NIH) | Public domain |
| `video-1.mp4` | Made by Open Sourcebook from the Wikipedia text. Its narration is an ElevenLabs voice, and its music bed is the earlier `curious` bed, made with ElevenLabs's music generation before the public-domain beds above replaced it; no sound effects | ElevenLabs's terms, on the owner's account |
| `audio-1.m4a` | Made by Open Sourcebook from the three sources, read by Kokoro (hexgrad/Kokoro-82M, the free voice on this computer), with no music | Kokoro is Apache-2.0 |

What was made from the sources quotes and adapts them, and is shared under CC BY-SA 4.0 like the Wikipedia text.

## Tools Open Sourcebook calls but does not ship

`ffmpeg` (you install it), `yt-dlp` and `faster-whisper` (installed in the optional sidecar image, `services/ytdlp-sidecar/`), the reading tools the launcher uses when you have installed them (`yt-dlp`, whisper.cpp, `whisper` or `whisper-ctranslate2`, Tesseract and poppler's `pdftoppm`; on a Mac, the system's own text recognition), and the coding agents themselves (Claude Code, Codex, OpenCode, Antigravity, Cursor, GitHub Copilot), which you install and sign in to under their own terms. Open Sourcebook launches them as they are.
