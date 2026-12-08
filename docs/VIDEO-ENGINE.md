# The video engine

How Open Sourcebook makes a drawn explainer video. The code is the scenes service, `services/scenes/`; every tool and setting in full is in its [`REFERENCE.md`](../services/scenes/REFERENCE.md). What a person sees of it: [Video](guide/video.md).

Your own agent does the writing and the design. Everything else, the building, the voice, the render and the checks, is code on your computer.

## The steps

<!-- steps: table -->
| Step | What happens | Where |
|---|---|---|
| 1. The ask | The engine sends the title, the brief, the length, the style and the passages from your sources | `engine/src/engines/video/`, `POST /videos` |
| 2. The plan | The agent reads the passages and says what the video is: its idea, its title and its style. If you asked to approve the scenes, it sends the scene list first and waits for you | `about_video`, `plan_scenes` |
| 3. The scenes | The agent writes the video beat by beat: the narration, its cites and its scene, together. Every quote is checked word for word against the passages | `write_beat` |
| 4. Looking | Each beat is built at once on the times of its spoken words, and the agent looks at stills of it as often as it wants | `look` |
| 5. The voice | The narration is spoken as it is written, and every word gets a time, so the pictures land on the words | `src/voice.ts` |
| 6. Render and watch | The agent renders the real video, watches it as a phone shows it, and reads what a viewer would notice | `render`, `watch`, `viewer_report` |
| 7. The fresh viewer | Only when the reviewer is turned on (it is off by default): a second turn that cannot see the script watches the finished video and gives notes, and the maker gets one turn to weigh them and polish | `src/review.ts` |
| 8. Hand over | The final mp4 goes back to the engine, which shows it with every cite | `GET /videos/:id/file` |

There is no clock, no count of looks and no fixed order inside the agent's turn. It works until it judges the video done, then calls `finish`. Nothing is scored or blocked.

## The drawing language

Each beat's scene is written in a small scene language, made for explainer videos: states at word numbers, things drawn as themselves, boards, stages and cameras. The agent's guide to it is [`scene-language.md`](../services/scenes/skills/make-a-video/references/scene-language.md).

| Part | What it is | Where |
|---|---|---|
| Scene language | The words a scene is written in, built into frames | `services/scenes/engine/language/` |
| Kits | Parts that compute their own steps: sorts, graphs, matrices, maths | `services/scenes/engine/kits/` |
| Pieces | About 50 ready-made things to put on screen, such as a number line, a timeline or a map | `services/scenes/pieces/` |
| Styles | The look of a video: line, fill, page, letters, motion and captions. Four are offered: Whiteboard, Blueprint, Flat illustrated and Documentary | `services/scenes/styles/` |
| Skills | What the agent reads: how to make a video, how to teach, voice and pictures | `services/scenes/skills/` |
| Toolbox | Web search, open archives of pictures, PDFs, video frames, cut-outs | `services/scenes/src/toolbox/` |

## The voice

| Voice | Needs | Word times |
|---|---|---|
| ElevenLabs | Your key | Real, from the service |
| Speechify | Your key | Real, from the service |
| Kokoro | Nothing: installed once, runs on your computer | From the model, fitted to the pauses heard |
| None | Nothing | Estimated; the video has no sound and the captions carry the words |

Music beds and a few sound effects come from a sound kit, placed by the agent on a scene and a word ([A voice](VOICE.md)).

## The render

Each scene is drawn with Remotion in headless Chrome, back to back, with captions burned in from every word's time, then an end card that names the sources and picture credits. The result is an mp4 with its sound, 1080 by 1920 (portrait) by default. The engine also knows landscape (16:9) and square (1:1); the app offers portrait only for now. ffmpeg reads it back as frames and sound for the agent's watching and the viewer report.

Only one video draws at a time on a computer, at low priority, so your own apps come first. A job and its draft are kept on disk, so a video stopped by a restart or by your plan's limit carries on from where it was.

## Where to change it

| You want to | Touch |
|---|---|
| Change how a video is drawn | `services/scenes/engine/` |
| Change what the agent knows | `services/scenes/skills/` |
| Add a style | One file in `services/scenes/styles/` |
| Add a piece | One folder in `services/scenes/pieces/` |
| Add a voice | One file beside `services/scenes/src/voice.ts` |

More: [Structure](STRUCTURE.md), [Extending](EXTENDING.md), [The job folder](JOB-FOLDER.md).
