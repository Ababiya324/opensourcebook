import type { Provider, SetupState } from "../api/types";
import { t } from "../strings";

/**
 * Whether the first-time steps are still to do: setup is not marked done, and
 * the person has not already connected an agent, passed the voice step (by
 * choosing a voice or by skipping it) and answered "Share usage statistics?"
 * (someone who set Open Sourcebook up before the steps existed never sees
 * them; the one-time card asks them that question instead).
 */
export function needsSetup(state: SetupState): boolean {
  return !state.done && !(state.providers.connected > 0 && voicePassed(state) && !usageUnanswered(state));
}

/** "Share usage statistics?" is not answered yet: nothing is sent until it is. An engine that does not say counts as answered. */
export function usageUnanswered(state: SetupState): boolean {
  return state.usage?.share === null;
}

/** The voice step is behind the person: a voice is chosen, or they skipped it. */
export function voicePassed(state: SetupState): boolean {
  return state.voice.set || state.voice.skipped;
}

/** Which step a person is on: the first one still to do. */
export function firstStep(state: SetupState): "providers" | "voice" | "share" | "try" {
  if (state.providers.connected === 0) return "providers";
  if (!voicePassed(state)) return "voice";
  if (usageUnanswered(state)) return "share";
  return state.voice.skipped && !state.voice.set ? "try" : "voice";
}

/** Connected is in the person's list and turned on; that, and nothing else, is what Next waits for. */
export const isConnected = (p: Provider) => p.added && p.enabled;

/** A to Z by name, whatever order the engine listed them in. */
export function byName(list: Provider[]): Provider[] {
  return [...list].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}

/** "2 providers connected · no voice yet", from what the engine says is set. */
export function summaryLine(connected: number, voiceSet: boolean): string {
  const agents = t(connected === 1 ? "setupSummary.providerOne" : "setupSummary.providerMany", { n: connected });
  return t("setupSummary.line", { agents, voice: voiceSet ? t("setupSummary.voiceSet") : t("setupSummary.noVoice") });
}
