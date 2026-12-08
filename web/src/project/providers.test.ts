import type { Provider } from "../api/types";
import { choices, said, tone, usable } from "./providers";

const base: Provider = {
  id: "gem",
  label: "Gemini CLI",
  added: true,
  enabled: true,
  state: "ready",
  headline: "Ready",
  pick: "agent:gem",
  models: [{ id: "flash", pick: "agent:gem:flash", label: "Gemini Flash", shown: true, favorite: false }],
  efforts: [],
};

describe("a provider that can't tell whether it is signed in", () => {
  const unsure: Provider = { ...base, signInUnknown: true, headline: "Installed. Can't tell if it is signed in.", detail: "engine words" };

  it("is still usable, and its models are still offered", () => {
    expect(usable(unsure)).toBe(true);
    expect(choices(unsure).map((c) => c.pick)).toEqual(["agent:gem:flash"]);
  });

  it("says so in the app's own words, with what to do, and is not marked plainly ready", () => {
    expect(said(unsure)).toBe("Installed. Can't tell if it is signed in. It may answer as it is. If it says it isn't signed in, sign in to Gemini CLI, then check again.");
    expect(tone(unsure)).toBe("warn");
    expect(tone(base)).toBe("on");
    expect(said(base)).toBe("Ready");
  });

  it("is not offered when signed out", () => {
    const out: Provider = { ...base, state: "signedOut", headline: "Not signed in" };
    expect(usable(out)).toBe(false);
    expect(choices(out)).toEqual([]);
  });
});
