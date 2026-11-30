// Kokoro's own process (src/kokoro.ts starts it): it loads the model once and speaks each phrase it is sent to a WAV
// file. It runs apart from the scenes service so the model's memory and its speech code never touch the service's own.
// Each message is { n, text, voice, speed, file }; each answer is { n, sounds } or { n, error }.
//
// The model is the one that also says how long it holds each sound (its `durations`, one per sound it reads, in
// frames of 600 samples at 24 kHz, rounded the way the model rounds them to make the audio). The answer's `sounds`
// carries them: each sound as the model's tokenizer spells it ("" for the padding at either end, " " between words),
// its frames, and the audio's length in seconds, with each written word's sounds as eSpeak NG reads it alone (the
// same reader Kokoro uses), so src/kokoro.ts can match the written words to the words read. When that model cannot be
// loaded (an older install, with no network to fetch it), the plain model given second speaks instead and `sounds`
// is left out: the words are then timed by estimate, as before.
import { writeFile } from "node:fs/promises";
import { KokoroTTS } from "kokoro-js";
import { phonemize } from "phonemizer";

const [model, dtype, plain] = process.argv.slice(2);
let tts;
let last;
let queue = Promise.resolve();

async function load() {
  let loaded;
  try {
    loaded = await KokoroTTS.from_pretrained(model, { dtype, device: "cpu" });
  } catch (error) {
    if (!plain || plain === model) throw error;
    process.stderr.write(`Kokoro's timed model could not be loaded (${error instanceof Error ? error.message : error}); speaking with the plain one, its word times estimated.\n`);
    loaded = await KokoroTTS.from_pretrained(plain, { dtype, device: "cpu" });
  }
  // kokoro-js keeps only the waveform of what the model gives; keep what it was given and the sound lengths too.
  const run = loaded.model;
  loaded.model = async (inputs) => {
    const out = await run(inputs);
    last = { ids: inputs.input_ids, durations: out.durations };
    return out;
  };
  return loaded;
}

/** Each written word's sounds, read alone with its punctuation left off ("" for a word that is only punctuation). */
async function alone(text, voice) {
  const language = voice.startsWith("a") ? "en-us" : "en";
  const out = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const bare = word.replace(/^[^\p{L}\p{N}$£€%&+=@#°]+|[^\p{L}\p{N}$£€%&+=@#°]+$/gu, "");
    out.push(bare ? (await phonemize(bare, language)).join(" ") : "");
  }
  return out;
}

async function soundsOf(audio, text, voice) {
  if (!last?.durations) return undefined;
  const ids = [...last.ids.data].map(Number);
  const durations = [...last.durations.data].map(Number);
  if (ids.length !== durations.length) return undefined;
  const vocab = tts.tokenizer.model.vocab;
  return {
    tokens: ids.map((id) => (id === 0 ? "" : (vocab[id] ?? ""))),
    frames: durations.map((d) => Math.max(1, Math.round(d))),
    seconds: audio.audio.length / audio.sampling_rate,
    words: await alone(text, voice).catch(() => undefined),
  };
}

process.on("message", (m) => {
  queue = queue.then(async () => {
    try {
      tts ??= await load();
      if (!(m.voice in tts.voices)) throw new Error(`Kokoro has no voice "${m.voice}". Its voices: ${Object.keys(tts.voices).join(", ")}.`);
      last = undefined;
      const audio = await tts.generate(m.text, { voice: m.voice, speed: m.speed });
      await writeFile(m.file, Buffer.from(audio.toWav()));
      const sounds = await soundsOf(audio, m.text, m.voice);
      process.send(sounds ? { n: m.n, sounds } : { n: m.n });
    } catch (error) {
      process.send({ n: m.n, error: error instanceof Error ? error.message : String(error) });
    }
  });
});
process.on("disconnect", () => process.exit(0));
