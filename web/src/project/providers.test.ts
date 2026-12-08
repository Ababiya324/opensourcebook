import type { Provider } from "../api/types";
import { sampleProviders } from "../test/fakeEngine";
import { choices, newChatStart, pickToKeep, said, tone, usable } from "./providers";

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

test("a pick is kept as its agent and model, with an effort only its agent takes", () => {
  expect(pickToKeep(sampleProviders, "agent:zeta:z-big", "high")).toEqual({ agent: "zeta", model: "z-big", effort: "high" });
  expect(pickToKeep(sampleProviders, "agent:alpha:a-one", "high")).toEqual({ agent: "alpha", model: "a-one", effort: null });
  // The agent with its own default model keeps no model.
  expect(pickToKeep(sampleProviders, "agent:zeta", undefined)).toEqual({ agent: "zeta", model: null, effort: null });
  expect(pickToKeep(sampleProviders, "agent:nobody:x", "low")).toBeUndefined();
});

test("a new chat starts on the last pick only with no default, and only while it can answer", () => {
  const last = { agent: "zeta", model: "z-big", effort: "high" };
  expect(newChatStart({ ...sampleProviders, picks: { "chat.last": last } })).toEqual({ pick: "agent:zeta:z-big", effort: "high" });
  expect(newChatStart({ ...sampleProviders, picks: { chat: { agent: "alpha" }, "chat.last": last } })).toEqual({});
  expect(newChatStart({ ...sampleProviders, picks: { "chat.last": { agent: "zeta", model: "z-gone" } } })).toEqual({});
  expect(newChatStart({ ...sampleProviders, picks: { "chat.last": { agent: "zeta", effort: "gone" } } })).toEqual({ pick: "agent:zeta" });
  const off = { ...sampleProviders, providers: sampleProviders.providers.map((p) => (p.id === "zeta" ? { ...p, enabled: false } : p)), picks: { "chat.last": last } };
  expect(newChatStart(off)).toEqual({});
  expect(newChatStart(undefined)).toEqual({});
});
