import type { StringKey } from "../strings";

/** One step of getting a key: its words, and the page it opens when it has one. */
export interface KeyGuideStep {
  text: StringKey;
  link?: { url: string; label: StringKey };
}

/**
 * How to get a key for a hosted voice service, step by step, ending at the key field. Read by the voice setup form
 * (`VoiceSetup.tsx`), which first-time setup and Settings › Voice both show. A service with no guide here shows only
 * its own "Where to get a key" link.
 */
export interface KeyGuide {
  /** What it costs, in a sentence taken from the service's own pricing page. */
  cost: StringKey;
  pricingUrl: string;
  steps: KeyGuideStep[];
}

/**
 * One entry per voice service id (`services/scenes/src/voices.ts`).
 *
 * Prices read from each service's own pricing page on 2026-12-08; check them again when changing the words:
 * - ElevenLabs, https://elevenlabs.io/pricing: Free $0 a month with 10k credits; Starter "Then $6 per month" (first
 *   month $1), the cheapest paid plan.
 * - Speechify, https://speechify.ai/pricing: API Free $0 a month, no card needed, with a monthly character allowance;
 *   Starter $10 a month, the cheapest paid plan.
 */
export const KEY_GUIDES: Record<string, KeyGuide> = {
  elevenlabs: {
    cost: "voiceKeyGuide.elevenlabsCost",
    pricingUrl: "https://elevenlabs.io/pricing",
    steps: [
      { text: "voiceKeyGuide.elevenlabsSignUp", link: { url: "https://elevenlabs.io/app/sign-up", label: "voiceKeyGuide.signUpLink" } },
      { text: "voiceKeyGuide.openKeys", link: { url: "https://elevenlabs.io/app/developers/api-keys", label: "voiceKeyGuide.keysLink" } },
      { text: "voiceKeyGuide.elevenlabsCreate" },
      { text: "voiceKeyGuide.copyKey" },
    ],
  },
  speechify: {
    cost: "voiceKeyGuide.speechifyCost",
    pricingUrl: "https://speechify.ai/pricing",
    steps: [
      { text: "voiceKeyGuide.speechifySignUp", link: { url: "https://platform.speechify.ai/signup", label: "voiceKeyGuide.signUpLink" } },
      { text: "voiceKeyGuide.openKeys", link: { url: "https://platform.speechify.ai/api-keys", label: "voiceKeyGuide.keysLink" } },
      { text: "voiceKeyGuide.speechifyCreate" },
      { text: "voiceKeyGuide.copyKey" },
    ],
  },
};
