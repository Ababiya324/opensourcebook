/**
 * The voice that speaks a video's narration. A voice takes the scenes' narration and gives back, per scene, an audio
 * file (or none) and the time of every word in seconds from the scene's start. Four ship here: ElevenLabs
 * (`eleven.ts`), whose word times are real, which a person has by giving a key; `silent`, the estimator alone with no
 * audio, which is what a video gets without a key, its captions carrying the words; and macOS `say`, a robotic voice
 * that only a person's own quick test turns on (`SCENES_VOICE=say`) and nothing chooses by itself. `say` has no word
 * times of its own, so each sentence is spoken and measured and its words share that time by the estimator's
 * weights, held to the pauses heard in it. Kokoro (`kokoro.ts`) is a voice that runs on this computer with no key, once
 * a person installs it and turns it on (`SCENES_VOICE=kokoro`); it is spoken sentence by sentence like `say`, but its
 * words take their times from the model's own sound lengths. Speechify (`speechify.ts`), a hosted voice with a
 * free monthly allowance, gives real word times like ElevenLabs, with its own key. `voices.ts` is the one list of them
 * that everything else reads.
 */
import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { synthTiming } from "../pipeline/lib/synth-timing.ts";
import { wordsOf } from "./script.ts";
import { chooseVoice, installedFacts, type VoiceFacts } from "./voice-choice.ts";
import { voiceService } from "./voices.ts";
import type { SceneTiming, Word } from "./scene.ts";

const run = promisify(execFile);

export interface Segment {
  id: string;
  text: string;
  /** The narration around it, for a voice that reads with context (not spoken). */
  previous?: string;
  next?: string;
}

export interface Spoken extends SceneTiming {
  id: string;
  /** A WAV file of this scene's voice, or undefined for a silent voice. */
  audio?: string;
}

export interface Voice {
  readonly id: string;
  readonly label: string;
  /** Whether it makes sound. */
  readonly real: boolean;
  /** What a person should know about it, in a line with what to do (no key, so no sound); absent for the voice they want. */
  readonly note?: string;
  /**
   * Fast and free enough to speak every script change while the agent writes, so scenes are built on the real word
   * times from the start. A slow or paid voice says false: scenes are written on estimates and built again at the end.
   */
  readonly quick: boolean;
  /** What the voice sounds like for this style: word times from another sound are spoken again. */
  sound(style: string): string;
  /** Throws `VoiceDown` when the voice cannot speak for a reason trying again will not fix. */
  speak(segments: Segment[], folder: string, signal?: AbortSignal, style?: string): Promise<Spoken[]>;
  /**
   * Whether the voice can speak now, as cheaply as it can tell without speaking (nothing paid for). Absent for a voice
   * that cannot go away. Unsure answers `ok`: speaking is then the check.
   */
  check?(signal?: AbortSignal): Promise<VoiceHealth>;
}

/** The voice, or what gives the voice of the moment (the voice set up in the app can change while the service runs). */
export type VoiceSource = Voice | (() => Voice);

/** The voice to use now. */
export function voiceNow(source: VoiceSource): Voice {
  return typeof source === "function" ? source() : source;
}

/** Why a voice cannot speak, when trying again will not help: no credits left, its key or account refused, or no answer. */
export type VoiceTrouble = "credits" | "refused" | "unreachable";

export type VoiceHealth = { ok: true } | { ok: false; trouble: VoiceTrouble; message: string };

/**
 * The voice cannot speak, for a reason trying again will not fix: the account is out of credits, the key or the
 * account was refused, or the voice service did not answer through every attempt. The message says it in a sentence.
 */
export class VoiceDown extends Error {
  readonly trouble: VoiceTrouble;
  constructor(message: string, trouble: VoiceTrouble) {
    super(message);
    this.name = "VoiceDown";
    this.trouble = trouble;
  }
}

/** The `VoiceDown` in what was thrown, if it is one. */
export function voiceDownOf(error: unknown): VoiceDown | undefined {
  return error instanceof VoiceDown ? error : undefined;
}

/** Time before a scene's first word, and after its last, so scenes do not run into each other. */
export const LEAD = 0.25;
export const TAIL = 0.45;

/** Estimated word times for a scene: the engine's estimator, about 2.4 words a second (146 words a minute: inside what a real voice does, measured at 135 for ElevenLabs). */
export function estimate(text: string): SceneTiming {
  const narration = synthTiming(wordsOf(text).map((w) => ({ text: w, beatId: "s" })), []);
  const words = narration.words.map((w) => ({ text: w.text, start: +(w.start + LEAD - 0.15).toFixed(3), end: +(w.end + LEAD - 0.15).toFixed(3) }));
  return { seconds: +(words.at(-1)!.end + TAIL).toFixed(3), words };
}

export function silentVoice(note?: string): Voice {
  return {
    id: "silent",
    label: "No voice (made without sound)",
    ...(note ? { note } : {}),
    real: false,
    quick: true,
    sound: () => "silent",
    async speak(segments) {
      return segments.map((s) => ({ id: s.id, ...estimate(s.text) }));
    },
  };
}

/** Sentences of a narration, each with its words, in order. */
export function sentences(text: string): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  for (const w of wordsOf(text)) {
    cur.push(w);
    if (/[.!?]["')\]]*$/.test(w)) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Spreads a measured stretch of speech over its words by the estimator's weights (longer words take longer). */
export function spread(words: string[], start: number, seconds: number): Word[] {
  const t = synthTiming(words.map((w) => ({ text: w, beatId: "s" })), []);
  const first = t.words[0]!.start;
  const last = t.words.at(-1)!.end;
  const scale = seconds / Math.max(0.01, last - first);
  return t.words.map((w) => ({ text: w.text, start: +(start + (w.start - first) * scale).toFixed(3), end: +(start + (w.end - first) * scale).toFixed(3) }));
}

async function seconds(file: string): Promise<number> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
  return Number(stdout.trim());
}

/** A stretch of quiet, in seconds. */
export interface Pause {
  start: number;
  end: number;
}

/** The speech in a sound, from where ffmpeg heard quiet: where it starts, how long it is, and the pauses inside it (all in the file's own seconds). */
export interface Speech {
  start: number;
  seconds: number;
  pauses: Pause[];
}

/**
 * Where the speech is in a file of `total` seconds, from ffmpeg's `silencedetect` lines: the quiet at the start and
 * end is cut, and the quiet between them is kept as pauses.
 */
export function speechOf(log: string, total: number): Speech {
  const starts = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1])));
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const lead = starts[0] !== undefined && starts[0] < 0.02 && ends[0] !== undefined ? ends[0] : 0;
  const lastStart = starts.at(-1);
  const tailFrom = lastStart !== undefined && lastStart > lead && (ends.length < starts.length || (ends.at(-1) ?? 0) >= total - 0.02) ? lastStart : total;
  const pauses = starts.flatMap((start, i) => (ends[i] !== undefined && start > lead && ends[i]! < tailFrom ? [{ start, end: ends[i]! }] : []));
  return { start: lead, seconds: Math.max(0.1, tailFrom - lead), pauses };
}

/** The speech in a file, without the silence a voice leaves at its start and end, and the pauses inside it. */
async function speech(file: string): Promise<Speech> {
  const total = await seconds(file);
  const { stderr } = await run("ffmpeg", ["-v", "info", "-i", file, "-af", "silencedetect=noise=-45dB:d=0.08", "-f", "null", "-"]);
  return speechOf(stderr, total);
}

/** Where a sentence may pause: after a word that ends a clause, or before a dash. */
const CLAUSE_END = /[,;:.!?—–…]["')\]]*$/;
const breaksAfter = (words: string[], k: number) => CLAUSE_END.test(words[k]!) || /^[—–-]+$/.test(words[k + 1] ?? "");
/** The shortest quiet taken as a spoken pause rather than a gap between sounds. */
const PAUSE = 0.12;

/**
 * A stretch of speech shared by its words when the voice gave no word times: the estimator's weights, held to the
 * pauses heard in the audio. The longest pauses are matched first, each to the clause end the estimate puts nearest
 * it (near enough, and in the same order as the pauses already matched); the words before it end where it starts and
 * the words after it start where it ends. A pause with no clause end near it, as the short quiet of some consonants,
 * is left alone. All times are seconds from the speech's start.
 */
export function spreadAtPauses(words: string[], seconds: number, pauses: Pause[]): Word[] {
  const est = spread(words, 0, seconds);
  const at = (k: number) => (est[k]!.end + est[k + 1]!.start) / 2;
  const ends = words.slice(0, -1).flatMap((_, k) => (breaksAfter(words, k) ? [k] : []));
  const tolerance = Math.max(0.5, seconds * 0.12);
  const cuts: { k: number; pause: Pause }[] = [];
  const heard = pauses.filter((p) => p.end - p.start >= PAUSE && p.start > 0 && p.end < seconds).sort((a, b) => b.end - b.start - (a.end - a.start));
  for (const pause of heard) {
    const mid = (pause.start + pause.end) / 2;
    const fits = ends.filter((k) => Math.abs(at(k) - mid) <= tolerance && cuts.every((c) => c.k !== k && k < c.k === pause.start < c.pause.start));
    const best = fits.sort((a, b) => Math.abs(at(a) - mid) - Math.abs(at(b) - mid))[0];
    if (best !== undefined) cuts.push({ k: best, pause });
  }
  cuts.sort((a, b) => a.k - b.k);
  const out: Word[] = [];
  let from = 0;
  let t = 0;
  for (const { k, pause } of [...cuts, { k: words.length - 1, pause: { start: seconds, end: seconds } }]) {
    out.push(...spread(words.slice(from, k + 1), t, Math.max(0.01, pause.start - t)));
    from = k + 1;
    t = pause.end;
  }
  return out;
}

/** How near a word's edge must be to a pause, or to the speech's own start and end, to be moved onto it. */
const SNAP = 0.25;

/**
 * Word times from a voice, made to agree with the audio of `seconds` of speech and the pauses heard in it. A word
 * edge near a pause is moved onto it: a word that runs into a pause ends where the pause starts, a word that starts
 * inside one starts where it ends, and a word that ends (or starts) a little before (after) one is held to it, since
 * the sound is heard up to the quiet. A pause inside a word, as between letters said one by one, is left alone. The
 * first word starts with the speech when it is near, and the last ends with it. All in the same seconds.
 */
export function fitToPauses(words: Word[], pauses: Pause[], seconds: number): Word[] {
  const out = words.map((w) => ({ ...w }));
  if (!out.length) return out;
  for (const p of pauses) {
    if (p.end - p.start < PAUSE) continue;
    const k = out.findLastIndex((w) => w.start < p.start);
    const before = out[k];
    const after = out[k + 1];
    if (before) {
      if (before.end > p.start && p.end >= before.end - 0.06 && p.start - before.start >= 0.05) before.end = p.start;
      else if (before.end <= p.start && p.start - before.end <= SNAP) before.end = p.start;
    }
    if (after) {
      if (after.start < p.end && after.end - p.end >= 0.05) after.start = p.end;
      else if (after.start >= p.end && after.start - p.end <= SNAP) after.start = p.end;
    }
  }
  if (out[0]!.start > 0 && out[0]!.start <= SNAP) out[0]!.start = 0;
  if (out.at(-1)!.end < seconds && seconds - out.at(-1)!.end <= SNAP) out.at(-1)!.end = seconds;
  return out;
}

/** A sentence spoken to its own file, with its words and, when the voice gave them, their times in that file. */
export interface SpokenSentence {
  file: string;
  words: string[];
  /** Each word's time in seconds from the file's start, one per word, from the voice itself. */
  times?: Word[];
}

/**
 * A sentence's words placed in the scene: its speech starts at `at`. With the voice's own times they are moved with
 * the cut speech and fitted to its pauses (`fitToPauses`); without, the speech is shared by the estimator's weights, held to its pauses.
 */
export function timeSentence(sentence: SpokenSentence, speech: Speech, at: number): Word[] {
  const relPauses = speech.pauses.map((p) => ({ start: p.start - speech.start, end: p.end - speech.start }));
  const rel = sentence.times && sentence.times.length === sentence.words.length ? fitToPauses(sentence.times.map((w) => ({ ...w, start: w.start - speech.start, end: w.end - speech.start })), relPauses, speech.seconds) : spreadAtPauses(sentence.words, speech.seconds, relPauses);
  const out: Word[] = [];
  let last = 0;
  for (const [i, w] of rel.entries()) {
    const start = Math.min(Math.max(w.start, last), speech.seconds - 0.02);
    const end = Math.min(Math.max(w.end, start + 0.02), speech.seconds);
    out.push({ text: sentence.words[i]!, start: +(at + start).toFixed(3), end: +(at + end).toFixed(3) });
    last = end;
  }
  return out;
}

/**
 * One scene from its sentences, each already spoken to its own file: each sentence's speech is measured and cut from
 * the quiet around it, and the scene's WAV is LEAD of silence, the sentences with a short breath between them, then
 * TAIL. A sentence's words take the times the voice gave for them, or else share its measured time by the
 * estimator's weights, held to the pauses heard in it (`timeSentence`). Used by every voice that speaks sentence by sentence.
 */
export async function joinSentences(id: string, spoken: SpokenSentence[], folder: string, signal?: AbortSignal): Promise<Spoken> {
  const breath = 0.18;
  const parts: (SpokenSentence & Speech)[] = [];
  for (const p of spoken) parts.push({ ...p, ...(await speech(p.file)) });
  const wav = join(folder, `${id}.wav`);
  const inputs = parts.flatMap((p) => ["-i", p.file]);
  const chain = parts.map((p, i) => `[${i}:a]atrim=start=${p.start.toFixed(3)}:duration=${p.seconds.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=mono,apad=pad_dur=${i < parts.length - 1 ? breath : 0}[p${i}]`);
  const filter = `${chain.join(";")};${parts.map((_, i) => `[p${i}]`).join("")}concat=n=${parts.length}:v=0:a=1[speech];[speech]adelay=${Math.round(LEAD * 1000)},apad=pad_dur=${TAIL}[out]`;
  await run("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", filter, "-map", "[out]", "-ar", "48000", "-ac", "1", wav], { signal });
  const words: Word[] = [];
  let t = LEAD;
  for (const p of parts) {
    words.push(...timeSentence(p, p, t));
    t += p.seconds + breath;
  }
  return { id, audio: wav, words, seconds: +(await seconds(wav)).toFixed(3) };
}

/** macOS `say`. Each sentence is spoken to its own file, and the scene is joined from them (`joinSentences`). */
export function sayVoice(o: { bin?: string; voice?: string; rate?: number; note?: string } = {}): Voice {
  const bin = o.bin ?? "say";
  return {
    id: "say",
    label: `This computer's voice${o.voice ? ` (${o.voice})` : ""}, robotic`,
    ...(o.note ? { note: o.note } : {}),
    real: true,
    quick: true,
    sound: () => `say:${o.voice ?? ""}:${o.rate ?? ""}`,
    async speak(segments, folder, signal) {
      mkdirSync(folder, { recursive: true });
      const out: Spoken[] = [];
      for (const seg of segments) {
        const parts: SpokenSentence[] = [];
        for (const [k, words] of sentences(seg.text).entries()) {
          const file = join(folder, `${seg.id}-${k}.aiff`);
          await run(bin, [...(o.voice ? ["-v", o.voice] : []), ...(o.rate ? ["-r", String(o.rate)] : []), "-o", file, words.join(" ")], { signal });
          parts.push({ file, words });
        }
        out.push(await joinSentences(seg.id, parts, folder, signal));
      }
      return out;
    },
  };
}

/**
 * The voice for these settings (`voice-choice.ts` decides, from the voice services' list in `voices.ts`): a named
 * service, else the first hosted one whose key is set, else no sound, on every system. `cacheDir` keeps what was
 * spoken so the same words are never paid for, or spoken, twice. `has` says what is installed here (each local
 * service's own check by default).
 */
export function voiceFromEnv(env: Record<string, string | undefined> = process.env, cacheDir?: string, has: VoiceFacts = installedFacts()): Voice {
  const choice = chooseVoice(env, has);
  const service = voiceService(choice.kind);
  if (!service || choice.kind === "silent") return silentVoice(choice.note);
  const voice = service.build(env, { ...(cacheDir ? { cacheDir } : {}) });
  return choice.note ? { ...voice, note: choice.note } : voice;
}
