/**
 * Kokoro: a voice that runs on this computer, with no key and nothing paid, on a Mac, Linux and Windows alike. It is
 * Kokoro-82M (its weights under Apache 2.0) run by kokoro-js (Apache 2.0) on ONNX Runtime (MIT), and it reads English.
 * It is not part of Open Sourcebook's own install: a person who wants it presses Install in Settings > Voice or runs
 * `opensourcebook voice install kokoro` (in a clone, `npm run voice:kokoro` in `services/scenes`), which
 * installs it into `voices/kokoro/` and fetches the model once (about 90 MB of the 600 MB, from Hugging Face; no text
 * is ever sent anywhere). After that it works offline. `docs/THIRD-PARTY.md` lists what it brings with it, eSpeak NG among them.
 *
 * Each sentence is spoken to its own file and the scene joined from them (`joinSentences`). The model reads sounds,
 * not letters, and decides how long it holds each one before it makes the audio; the model run here says so (its
 * timed version), and each word's time is the time of its own sounds (`wordTimes`), kept out of the pauses heard in
 * the audio. When the sounds cannot be matched to the words, or the model gave none, the sentence's words share its
 * measured time by estimate, held to those pauses. A sentence too long for the model at once (it reads about 500
 * sounds) is spoken in phrases. What it spoke is kept with its times by its words and voice, so a rewrite speaks only
 * the sentences that changed.
 */
import { type ChildProcess, fork } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Word } from "./scene.ts";
import { joinSentences, sentences, spread, type Spoken, type SpokenSentence, type Voice } from "./voice.ts";
import { NoSample, setting, type VoiceOption, type VoiceService } from "./voices.ts";

/** Where the person's own install of Kokoro lives (`opensourcebook voice install kokoro`). */
export const KOKORO_HOME = join(import.meta.dirname, "..", "voices", "kokoro");
/**
 * The model and its precision: Kokoro-82M in the version that also gives how long it holds each sound.
 * `voices/kokoro/package.json` fetches the same at install; keep the two alike. An install from before it speaks with
 * the plain model until this one is fetched, its words timed by estimate.
 */
export const KOKORO_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";
const PLAIN_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
const DTYPE = "q8";
/** Kokoro's best-graded English voice. `SCENES_KOKORO_VOICE` names another (`af_bella`, `bf_emma`, `am_michael`...). */
export const KOKORO_VOICE = "af_heart";
/**
 * How fast it reads, against the model's own pace. The model's own is brisk for teaching: about 220 words a minute from
 * a scene's first word to its last, as the scene is timed. 0.7 is about 155, near the silent voice's 146 and inside what
 * ElevenLabs measured on real scenes (104 to 164). `SCENES_KOKORO_SPEED` sets another.
 */
export const KOKORO_SPEED = 0.7;
/** Most words given to the model at once: well inside the about 500 sounds it reads before it cuts the rest off. */
const MOST_WORDS = 40;

/** Whether Kokoro is installed on this computer. */
export function kokoroInstalled(home = KOKORO_HOME): boolean {
  return existsSync(join(home, "node_modules", "kokoro-js", "package.json"));
}

/** A sentence cut into phrases the model reads whole: after a comma, colon, semicolon or dash where it can, else by count. */
export function phrases(words: string[], most = MOST_WORDS): string[][] {
  const out: string[][] = [];
  let rest = words;
  while (rest.length > most) {
    let cut = -1;
    for (let i = most - 1; i >= Math.floor(most / 3); i--) {
      if (/[,;:—–]["')\]]*$/.test(rest[i]!) || rest[i + 1] === "—" || rest[i + 1] === "–") {
        cut = i + 1;
        break;
      }
    }
    if (cut < 0) cut = most;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.length) out.push(rest);
  return out;
}

/**
 * What the model held, as it says: each sound it read as its tokenizer spells it ("" for the padding at either end,
 * " " between words, punctuation as itself), how many frames it held each, and the audio's length in seconds. With
 * them, each written word's sounds as the same reader gives them for the word alone, when it could say.
 */
export interface Sounds {
  tokens: string[];
  frames: number[];
  seconds: number;
  words?: string[];
}

/** What speaks a phrase to a WAV file and says what sounds it held, when it can: the model, or a test's stand-in. */
export type Speaker = (text: string, o: { voice: string; speed: number }, file: string) => Promise<Sounds | undefined | void>;

/** Sounds that are punctuation: the model holds them as pauses, not as part of a word. */
const MARK = /^[;:,.!?¡¿—–…"«»“”()[\]{}]$/;
/** Marks on a sound (stress, length) that are not sounds of their own. */
const MODIFIER = /^[ˈˌːˑ]$/;

/** One spoken word as the model read it: when its sounds start and end, and how many sounds it has. */
interface Said {
  start: number;
  end: number;
  size: number;
  /** Its first sound ("vowel" for any vowel), when it has one. */
  first?: string;
}

/** The words the model read, from its sounds: split where it read a space, punctuation left out of a word's time. */
function saidWords(sounds: Sounds): Said[] | undefined {
  const { tokens, frames, seconds } = sounds;
  const total = frames.reduce((a, b) => a + b, 0);
  if (tokens.length !== frames.length || !tokens.length || !(seconds > 0) || !(total > 0) || frames.some((f) => !Number.isFinite(f) || f < 0)) return undefined;
  const perFrame = seconds / total;
  const out: Said[] = [];
  let cur: { from: number; to: number; first?: number; last?: number; size: number; sounds: string } | undefined;
  let t = 0;
  const close = () => {
    if (cur) {
      const first = firstSound(cur.sounds);
      out.push(cur.first === undefined ? { start: cur.from, end: cur.to, size: 0 } : { start: cur.first, end: cur.last!, size: cur.size, ...(first ? { first } : {}) });
    }
    cur = undefined;
  };
  for (const [i, token] of tokens.entries()) {
    const start = t;
    t += frames[i]! * perFrame;
    if (token === "" || token === " ") {
      close();
      continue;
    }
    cur ??= { from: start, to: t, size: 0, sounds: "" };
    cur.to = t;
    cur.sounds += token;
    if (MARK.test(token)) continue;
    cur.first ??= start;
    cur.last = t;
    if (!MODIFIER.test(token)) cur.size++;
  }
  close();
  return out;
}

/**
 * About how many sounds a written word is read with: its letters, or more for one read letter by letter (no vowel, or
 * a few capitals), a digit read as a number word, a symbol read as a word.
 */
export function soundsIn(word: string): number {
  const letters = word.match(/\p{L}/gu) ?? [];
  const spelled = letters.length > 1 && (!/[aeiouy]/i.test(letters.join("")) || (letters.length <= 5 && letters.join("") === letters.join("").toUpperCase() && /\p{Lu}/u.test(letters.join(""))));
  const digits = word.match(/\d/g)?.length ?? 0;
  const symbols = word.match(/[$£€%&+=@#°×÷]/g)?.length ?? 0;
  return letters.length * (spelled ? 2.5 : 0.85) + digits * 4.5 + symbols * 5;
}

/** Vowel sounds: two words that both start with one may start with different ones (a word read alone is stressed, in a sentence often not). */
const VOWEL = /^[aeiouyæɑɐəɛɜɪɔʊʌɚᵻɒœøɘɵɤɯ]/;

/** The first sound of a word's sounds, as the model spells it, or undefined when it has none. */
function firstSound(sounds: string): string | undefined {
  const first = [...sounds.replace(/r/g, "ɹ").replace(/x/g, "k").replace(/ʲ/g, "j").replace(/ɬ/g, "l")].find((c) => !MODIFIER.test(c) && !MARK.test(c) && c.trim());
  return first && VOWEL.test(first) ? "vowel" : first;
}

/** How many sounds a word's sounds hold, stress and length marks and punctuation left out. */
const soundCount = (sounds: string) => [...sounds].filter((c) => c.trim() && !MODIFIER.test(c) && !MARK.test(c)).length;

/** Most written words one read word is matched with, and most read words one written word is matched with (a long number). */
const MOST_WRITTEN = 4;
const MOST_READ = 14;
/** The most a match may cost a word, on average, before the sounds are taken not to be these words. */
const MOST_COST = 0.35;

/**
 * Each word's time in a phrase the model spoke, from its sounds: the written words are matched in order to the words
 * the model read. Mostly that is one to one; a number or a symbol is read as several words, and a dash may be read as
 * a pause or not at all, so the match is the one whose lengths agree best. A written word gets the time from its read
 * words' first sound to their last; written words that share one read word share its time by the estimator's weights.
 * Undefined when the sounds cannot be matched well, so the sentence is timed by estimate instead. Seconds from the
 * file's start.
 */
export function wordTimes(words: string[], sounds: Sounds): Word[] | undefined {
  const said = saidWords(sounds);
  if (!said?.length || !words.length) return undefined;
  const alone = sounds.words?.length === words.length ? sounds.words : undefined;
  const written = alone ? alone.map(soundCount) : words.map(soundsIn);
  const scale = said.reduce((a, s) => a + s.size, 0) / Math.max(1, written.reduce((a, b) => a + b, 0));
  const W = words.length;
  const G = said.length;
  const cost: number[][] = Array.from({ length: W + 1 }, () => new Array<number>(G + 1).fill(Infinity));
  const step: [number, number][][] = Array.from({ length: W + 1 }, () => new Array<[number, number]>(G + 1));
  cost[0]![0] = 0;
  for (let i = 0; i < W; i++) {
    for (let j = 0; j <= G; j++) {
      const here = cost[i]![j]!;
      if (here === Infinity) continue;
      for (let a = 1; a <= MOST_WRITTEN && i + a <= W; a++) {
        const w = written.slice(i, i + a).reduce((x, y) => x + y, 0);
        for (let b = 0; b <= MOST_READ && j + b <= G; b++) {
          if (a > 1 && b > 1) break;
          if (b === 0 && w > 0) continue;
          const g = said.slice(j, j + b).reduce((x, s) => x + s.size, 0);
          const wFirst = alone && firstSound(alone[i]!);
          const sFirst = b && said[j]!.first;
          const unlike = wFirst && sFirst && wFirst !== sFirst ? 0.5 : 0;
          const c = here + Math.abs(Math.log((w * scale + 1) / (g + 1))) + unlike + 0.8 * (a - 1) + 0.25 * Math.max(0, b - 1) + (b === 0 ? 0.2 : 0);
          if (c < cost[i + a]![j + b]!) {
            cost[i + a]![j + b] = c;
            step[i + a]![j + b] = [a, b];
          }
        }
      }
    }
  }
  // A good match costs about a tenth a word (the recorded sentences: 0.10 to 0.16); another sentence's sounds, about half.
  if (cost[W]![G]! === Infinity || cost[W]![G]! / W > MOST_COST) return undefined;
  const blocks: { i: number; a: number; j: number; b: number }[] = [];
  for (let i = W, j = G; i > 0; ) {
    const [a, b] = step[i]![j]!;
    blocks.unshift({ i: i - a, a, j: j - b, b });
    i -= a;
    j -= b;
  }
  const out: Word[] = [];
  let last = said[0]!.start;
  for (const { i, a, j, b } of blocks) {
    const start = b ? said[j]!.start : last;
    const end = b ? said[j + b - 1]!.end : last;
    const group = words.slice(i, i + a);
    if (a === 1) out.push({ text: group[0]!, start, end });
    else out.push(...spread(group, start, Math.max(0.01, end - start)).map((w, k) => ({ ...w, text: group[k]! })));
    last = end;
  }
  return out.map((w) => ({ text: w.text, start: +w.start.toFixed(3), end: +w.end.toFixed(3) }));
}

const speakers = new Map<string, Speaker>();

/**
 * The model, in its own process (`voices/kokoro/speak.mjs`), started on first use and kept while the service runs,
 * one for each install: the voice and its samples share it. Apart, its memory and its speech code (which takes over a
 * process's handling of errors) never touch the service. It holds the service open only while it speaks.
 */
function modelSpeaker(home: string): Speaker {
  let speaker = speakers.get(home);
  if (!speaker) speakers.set(home, (speaker = startSpeaker(home)));
  return speaker;
}

function startSpeaker(home: string): Speaker {
  let child: ChildProcess | undefined;
  let n = 0;
  const waiting = new Map<number, { resolve: (sounds: Sounds | undefined) => void; reject: (e: Error) => void }>();
  let said = "";
  const hold = (on: boolean) => {
    if (!child) return;
    const channel = child.channel as { ref(): void; unref(): void } | undefined;
    if (on) (child.ref(), channel?.ref());
    else (child.unref(), channel?.unref());
  };
  const start = (): ChildProcess => {
    const c = fork(join(home, "speak.mjs"), [KOKORO_MODEL, DTYPE, PLAIN_MODEL], { cwd: home, execArgv: [], stdio: ["ignore", "ignore", "pipe", "ipc"] });
    c.stderr!.on("data", (d: Buffer) => (said = (said + d.toString()).slice(-2000)));
    (c.stderr as unknown as { unref(): void }).unref();
    c.on("message", (m: { n: number; error?: string; sounds?: Sounds }) => {
      const w = waiting.get(m.n);
      waiting.delete(m.n);
      if (!waiting.size) hold(false);
      if (m.error) w?.reject(new Error(`Kokoro could not speak: ${m.error}`));
      else w?.resolve(m.sounds);
    });
    c.on("exit", (code, sig) => {
      child = undefined;
      const why = new Error(`Kokoro's process ended (${sig ?? code})${said.trim() ? `: ${said.trim().split("\n").at(-1)}` : ""}.`);
      for (const w of waiting.values()) w.reject(why);
      waiting.clear();
    });
    return c;
  };
  return (text, { voice, speed }, file) =>
    new Promise<Sounds | undefined>((resolve, reject) => {
      child ??= start();
      const id = ++n;
      waiting.set(id, { resolve, reject });
      hold(true);
      child.send({ n: id, text, voice, speed, file });
    });
}

export function kokoroVoice(o: { voice?: string; speed?: number; cacheDir?: string; home?: string; speaker?: Speaker } = {}): Voice {
  const voice = o.voice ?? KOKORO_VOICE;
  const speed = o.speed ?? KOKORO_SPEED;
  const speaker = o.speaker ?? modelSpeaker(o.home ?? KOKORO_HOME);
  return {
    id: "kokoro",
    label: `Kokoro, a voice on this computer (${voice})`,
    real: true,
    quick: true,
    sound: () => `kokoro:${voice}:${speed}`,
    async speak(segments, folder, signal) {
      mkdirSync(folder, { recursive: true });
      const out: Spoken[] = [];
      for (const seg of segments) {
        const parts: SpokenSentence[] = [];
        for (const [k, sentence] of sentences(seg.text).entries()) {
          for (const [j, words] of phrases(sentence).entries()) {
            signal?.throwIfAborted();
            const text = words.join(" ");
            const file = join(folder, `${seg.id}-${k}-${j}.wav`);
            const kept = o.cacheDir && join(o.cacheDir, `kokoro-${createHash("sha256").update(JSON.stringify([KOKORO_MODEL, DTYPE, voice, speed, text])).digest("hex").slice(0, 32)}`);
            let sounds = kept ? keptSounds(kept) : undefined;
            if (kept && sounds) copyFileSync(`${kept}.wav`, file);
            else {
              sounds = (await speaker(text, { voice, speed }, file)) ?? undefined;
              // Only what was timed is kept: speech the plain model made is made again once the timed one is here.
              if (kept && sounds) {
                mkdirSync(o.cacheDir!, { recursive: true });
                copyFileSync(file, `${kept}.wav`);
                writeFileSync(`${kept}.json`, JSON.stringify(sounds));
              }
            }
            const times = sounds && wordTimes(words, sounds);
            parts.push({ file, words, ...(times ? { times } : {}) });
          }
        }
        out.push(await joinSentences(seg.id, parts, folder, signal));
      }
      return out;
    },
  };
}

/** What a speaking kept before says it held, when both its audio and its sounds are there. */
function keptSounds(kept: string): Sounds | undefined {
  if (!existsSync(`${kept}.wav`) || !existsSync(`${kept}.json`)) return undefined;
  try {
    const sounds = JSON.parse(readFileSync(`${kept}.json`, "utf8")) as Sounds;
    return Array.isArray(sounds.tokens) && Array.isArray(sounds.frames) && sounds.seconds > 0 ? sounds : undefined;
  } catch {
    return undefined;
  }
}

/** One of Kokoro's voices, as `voices/kokoro/voices.json` lists it. */
interface KokoroVoiceInfo {
  id: string;
  name: string;
  accent: string;
  gender: string;
  grade: string;
}

/** Kokoro's voices, best first by the grade its makers give each (`voices/kokoro/voices.json`). */
export function kokoroVoices(home = KOKORO_HOME): KokoroVoiceInfo[] {
  try {
    const list = (JSON.parse(readFileSync(join(home, "voices.json"), "utf8")) as { voices?: KokoroVoiceInfo[] }).voices;
    return Array.isArray(list) ? list.filter((v) => typeof v?.id === "string" && typeof v.name === "string") : [];
  } catch {
    return [];
  }
}

/** A Kokoro voice as one to pick in Settings > Voice. */
export function kokoroOption(v: KokoroVoiceInfo, sample: boolean): VoiceOption {
  return { id: v.id, label: v.name, description: `${v.gender[0]?.toUpperCase() ?? ""}${v.gender.slice(1)}, graded ${v.grade}`, language: `${v.accent} English`, sample };
}

/** What a sample says: a line of teaching, so the voice is heard at the pace it explains at. */
const SAMPLE_TEXT = "A lever is a stiff bar that turns on one point. Push down far from that point, and a small push lifts a heavy load.";

/**
 * Kokoro as a voice service: on this computer, no key. It is not installed by the app (a download of a few hundred MB):
 * the person runs its install command once, and the app checks again.
 */
export function kokoroService(): VoiceService {
  return {
    id: "kokoro",
    label: "On this computer",
    where: "local",
    about: "Kokoro, a free voice that runs on this computer with no key and nothing sent anywhere; plainer than the hosted ones. Installed once.",
    voiceSetting: "SCENES_KOKORO_VOICE",
    defaultVoice: KOKORO_VOICE,
    installed: () => kokoroInstalled(),
    // Its voices are listed whether or not it is installed; a sample is spoken here, so only once it is.
    listVoices: async () => kokoroVoices().map((v) => kokoroOption(v, kokoroInstalled())),
    sample: async (voiceId, _key, signal) => {
      if (!kokoroInstalled() || !kokoroVoices().some((v) => v.id === voiceId)) throw new NoSample();
      const dir = mkdtempSync(join(tmpdir(), "opensourcebook-kokoro-sample-"));
      try {
        const file = join(dir, "sample.wav");
        await modelSpeaker(KOKORO_HOME)(SAMPLE_TEXT, { voice: voiceId, speed: KOKORO_SPEED }, file);
        signal?.throwIfAborted();
        return { bytes: new Uint8Array(readFileSync(file)), contentType: "audio/wav" };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    install: { command: "opensourcebook voice install kokoro" },
    offered: true,
    build: (s, o) => {
      const voice = setting(s, "SCENES_KOKORO_VOICE");
      return kokoroVoice({ ...(voice ? { voice } : {}), ...(Number(s.SCENES_KOKORO_SPEED) > 0 ? { speed: Number(s.SCENES_KOKORO_SPEED) } : {}), ...(o.cacheDir ? { cacheDir: o.cacheDir } : {}) });
    },
  };
}
