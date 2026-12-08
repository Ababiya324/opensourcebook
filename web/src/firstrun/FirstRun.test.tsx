import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { redesignRoutes, sampleProviders, sampleSetup, sampleVoiceSetup, type FakeRequest, type Handler } from "../test/fakeEngine";
import { renderApp } from "../test/render";
import { byName, firstStep, needsSetup, summaryLine } from "./rules";
import type { Provider, Providers, SetupState } from "../api/types";

const mark = sampleProviders.providers[0]!.mark;
const base = { added: false, enabled: false, headline: "", pick: "", models: [], efforts: [] };
/** Three agents out of A to Z order: one signed in, one not signed in, one not installed. */
const found: Providers = {
  connector: { configured: true, reachable: true },
  providers: [
    { ...base, id: "agy", label: "Antigravity", state: "missing", install: { command: "npm i -g agy", url: "https://agy.example" }, signIn: "agy login" },
    { ...base, id: "cur", label: "Cursor", mark, state: "signedOut", signIn: "cur login" },
    { ...base, id: "cla", label: "Claude Code", state: "ready" },
  ] satisfies Provider[],
};
const setupOf = (over: Partial<SetupState>): SetupState => ({ ...sampleSetup, ...over });
const fresh = setupOf({ done: false, providers: { connected: 0, ready: 0 }, voice: { set: false, skipped: false } });

/** A fake engine where the providers list changes as the page patches it, like the engine's. */
function engineWith(setup: SetupState, providers: Providers = found, extra: Record<string, Handler> = {}) {
  let list = providers;
  let patched = false;
  return {
    ...redesignRoutes,
    "GET /v1/setup": () => ({ ...setup, providers: patched ? { connected: list.providers.filter((p) => p.added && p.enabled).length, ready: 0 } : setup.providers }),
    "GET /v1/providers": () => list,
    "PATCH /v1/providers/:id": (req: FakeRequest) => {
      patched = true;
      list = { ...list, providers: list.providers.map((p) => (p.id === req.params.id ? { ...p, ...(req.body as object) } : p)) };
      return list;
    },
    ...extra,
  };
}

describe("the redirect rules", () => {
  it("needs setup only when it is not done and the person has not already connected an agent and a voice", () => {
    expect(needsSetup(fresh)).toBe(true);
    expect(needsSetup(setupOf({ providers: { connected: 1, ready: 1 }, voice: { set: false, skipped: false } }))).toBe(true);
    expect(needsSetup(setupOf({ providers: { connected: 1, ready: 1 }, voice: { set: true, skipped: false } }))).toBe(false);
    // A skipped voice step is passed, so setup does not come back to it.
    expect(needsSetup(setupOf({ providers: { connected: 1, ready: 1 }, voice: { set: false, skipped: true } }))).toBe(false);
    expect(needsSetup(setupOf({ providers: { connected: 0, ready: 0 }, voice: { set: false, skipped: true } }))).toBe(true);
    expect(needsSetup(setupOf({ done: true, providers: { connected: 0, ready: 0 }, voice: { set: false, skipped: false } }))).toBe(false);
  });

  it("returns a person to the first step still to do", () => {
    expect(firstStep(fresh)).toBe("providers");
    expect(firstStep(setupOf({ providers: { connected: 2, ready: 1 }, voice: { set: false, skipped: false } }))).toBe("voice");
    expect(firstStep(setupOf({ providers: { connected: 2, ready: 1 }, voice: { set: false, skipped: true } }))).toBe("try");
  });

  it("opens a fresh install on step 1 instead of Home", async () => {
    renderApp("/", engineWith(fresh));
    expect(await screen.findByRole("heading", { name: /Connect (the|your) coding agent/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Your projects" })).not.toBeInTheDocument();
  });

  it("opens Home for someone who is already set up", async () => {
    const routes = engineWith(setupOf({ done: true }), found, { "GET /v1/projects": { projects: [] } });
    renderApp("/", routes);
    await waitFor(() => expect(screen.queryByText("Set up")).not.toBeInTheDocument());
    expect(screen.queryByRole("heading", { name: /Connect (the|your) coding agent/ })).not.toBeInTheDocument();
  });

  it("opens Home when the engine cannot say", async () => {
    renderApp("/", { ...redesignRoutes, "GET /v1/setup": [500, { error: "boom", message: "No" }], "GET /v1/projects": { projects: [] } });
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Connect (the|your) coding agent/ })).not.toBeInTheDocument());
  });

  it("resumes at voice for a person who connected an agent and left", async () => {
    const connected: Providers = { ...found, providers: found.providers.map((p) => (p.id === "cla" ? { ...p, added: true, enabled: true } : p)) };
    renderApp("/", engineWith(setupOf({ ...fresh, providers: { connected: 1, ready: 1 } }), connected));
    expect(await screen.findByRole("heading", { name: "Give your videos and audio a voice" })).toBeInTheDocument();
  });

  it("sends a later step back to the first while no agent is connected", async () => {
    renderApp("/welcome/voice", engineWith(fresh));
    expect(await screen.findByRole("heading", { name: /Connect (the|your) coding agent/ })).toBeInTheDocument();
  });
});

describe("step 1: providers", () => {
  it("lists the agents A to Z with Connect or How to connect, none picked and Next waiting", async () => {
    expect(byName(found.providers).map((p) => p.label)).toEqual(["Antigravity", "Claude Code", "Cursor"]);
    renderApp("/welcome/providers", engineWith(fresh));
    await screen.findByRole("button", { name: "Connect Claude Code" });
    const rows = [...screen.getByRole("list", { name: "Coding agents" }).children];
    expect(rows.map((r) => r.querySelector("b")?.textContent)).toEqual(["Antigravity", "Claude Code", "Cursor"]);
    expect(screen.getByRole("button", { name: "Connect Claude Code" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect Cursor" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "How to connect Antigravity" })).toBeInTheDocument();
    expect(screen.getByText("Listed A to Z. Connect at least one to go on.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.queryByText(/default|recommended/i)).not.toBeInTheDocument();
  });

  it("connects one with the engine's own patch, then goes on to voice", async () => {
    const { calls } = renderApp("/welcome/providers", engineWith(fresh));
    await userEvent.click(await screen.findByRole("button", { name: "Connect Claude Code" }));
    expect(await screen.findByText("Connected")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ path: "/v1/providers/cla", body: { added: true, enabled: true } });
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("heading", { name: "Give your videos and audio a voice" })).toBeInTheDocument();
  });

  it("shows the engine's install and sign-in commands for one that is not found, and Check again asks fresh", async () => {
    const { calls } = renderApp("/welcome/providers", engineWith(fresh));
    await userEvent.click(await screen.findByRole("button", { name: "How to connect Antigravity" }));
    const how = screen.getByRole("group", { name: "How to connect Antigravity" });
    expect(within(how).getByText("npm i -g agy")).toBeInTheDocument();
    expect(within(how).getByText("agy login")).toBeInTheDocument();
    await userEvent.click(within(how).getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(calls.some((c) => c.path === "/v1/providers" && c.query.get("fresh") === "1")).toBe(true));
    // Still not found after the check: it says plainly that a restart is what is left.
    expect(await within(how).findByRole("status")).toHaveTextContent("If you just installed it, close Open Sourcebook and open it again");
  });

  it("shows each of the three states apart: ready to connect, installed but not signed in with its sign-in, not installed with its install", async () => {
    renderApp("/welcome/providers", engineWith(fresh));
    const row = async (label: string) => (await screen.findByText(label, { selector: "b" })).closest("li")!;

    const ready = await row("Claude Code");
    expect(ready).toHaveTextContent("Found on this computer, signed in");
    expect(within(ready).getByRole("button", { name: "Connect Claude Code" })).toBeInTheDocument();
    expect(within(ready).queryByRole("group")).not.toBeInTheDocument();

    const signedOut = await row("Cursor");
    expect(signedOut).toHaveTextContent("Found on this computer · not signed in yet");
    const signIn = within(signedOut).getByRole("group", { name: "How to connect Cursor" });
    expect(signIn).toHaveTextContent("Sign in to Cursor");
    expect(within(signIn).getByText("cur login")).toBeInTheDocument();
    expect(signIn).not.toHaveTextContent("Install it");

    const missing = await row("Antigravity");
    expect(missing).toHaveTextContent("Not found on this computer");
    expect(within(missing).queryByRole("button", { name: "Connect Antigravity" })).not.toBeInTheDocument();
    await userEvent.click(within(missing).getByRole("button", { name: "How to connect Antigravity" }));
    expect(within(missing).getByText("npm i -g agy")).toBeInTheDocument();
  });

  it("says it can't tell whether one is signed in, offers its sign-in, and lets it be connected", async () => {
    const unsure: Providers = { ...found, providers: [{ ...base, id: "gem", label: "Gemini CLI", state: "ready", signInUnknown: true, signIn: "gemini", install: { command: "npm i -g gem", url: "https://gem.example" } }] };
    renderApp("/welcome/providers", engineWith(fresh, unsure, { "GET /launcher/agents/:id/sign-in": { agent: "gem", state: "idle" } }));
    const row = (await screen.findByText("Gemini CLI", { selector: "b" })).closest("li")!;
    expect(row).toHaveTextContent("Found on this computer · can't tell if it is signed in");
    expect(row).not.toHaveTextContent("not signed in yet");
    const how = within(row).getByRole("group", { name: "How to connect Gemini CLI" });
    expect(how).toHaveTextContent("If Gemini CLI isn't signed in yet");
    expect(await within(how).findByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(how).not.toHaveTextContent("Install it");
    await userEvent.click(within(row).getByRole("button", { name: "Connect Gemini CLI" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Next" })).toBeEnabled());
  });

  it("shows the Sign in step for a signed-out agent that signs in through its own protocol", async () => {
    const out: Providers = { ...found, providers: [{ ...base, id: "vib", label: "Mistral Vibe", state: "signedOut", signIn: "vibe --setup" }] };
    renderApp("/welcome/providers", engineWith(fresh, out, { "GET /launcher/agents/:id/sign-in": { agent: "vib", state: "idle" } }));
    const row = (await screen.findByText("Mistral Vibe", { selector: "b" })).closest("li")!;
    expect(row).toHaveTextContent("Found on this computer · not signed in yet");
    const how = within(row).getByRole("group", { name: "How to connect Mistral Vibe" });
    expect(how).toHaveTextContent("Sign in to Mistral Vibe");
    expect(await within(how).findByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });

  it("links the install page when the agent has no command", async () => {
    const routes = engineWith(fresh, { ...found, providers: [{ ...found.providers[0]!, install: { url: "https://agy.example/install" }, signIn: undefined }] });
    renderApp("/welcome/providers", routes);
    await userEvent.click(await screen.findByRole("button", { name: "How to connect Antigravity" }));
    expect(screen.getByRole("link", { name: "its own page" })).toHaveAttribute("href", "https://agy.example/install");
  });

  it("disconnects a connected one", async () => {
    const connected: Providers = { ...found, providers: found.providers.map((p) => (p.id === "cla" ? { ...p, added: true, enabled: true } : p)) };
    const { calls } = renderApp("/welcome/providers", engineWith(fresh, connected));
    await userEvent.click(await screen.findByRole("button", { name: "Disconnect Claude Code" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Next" })).toBeDisabled());
    expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ body: { added: false, enabled: false } });
  });

  it("says so when the connector cannot be reached", async () => {
    renderApp("/welcome/providers", engineWith(fresh, { ...found, connector: { configured: true, reachable: false } }));
    expect(await screen.findByText(/can't reach the connector/)).toBeInTheDocument();
  });
});

describe("step 1: full access for an agent nothing holds", () => {
  const vibe: Provider = { ...base, id: "vib", label: "Mistral Vibe", state: "ready", openSwitch: { on: false, limits: ["commands"], keeps: ["tools", "folder", "skills", "longAnswers", "pictures"] } };
  const held: Provider = { ...base, id: "cla", label: "Claude Code", state: "ready", held: "own" };
  const list: Providers = { connector: { configured: true, reachable: true }, providers: [vibe, held] };
  /** The engine's patch: `open` turns its switch, the rest is kept on the provider. */
  const routes = () => {
    let now = list;
    return engineWith(fresh, list, {
      "PATCH /v1/providers/:id": (req: FakeRequest) => {
        const { open, ...rest } = req.body as { open?: boolean };
        now = { ...now, providers: now.providers.map((p) => (p.id !== req.params.id ? p : { ...p, ...rest, ...(open !== undefined && p.openSwitch ? { openSwitch: { ...p.openSwitch, on: open } } : {}) })) };
        return now;
      },
    });
  };

  it("shows the switch, off and marked recommended, once one is connected, with what is limited and what on means; it saves", async () => {
    const { calls } = renderApp("/welcome/providers", routes());
    expect(screen.queryByRole("switch", { name: "Full access for Mistral Vibe" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Connect Mistral Vibe" }));
    const access = await screen.findByRole("switch", { name: "Full access for Mistral Vibe" });
    expect(access).toHaveAttribute("aria-checked", "false");
    const box = screen.getByRole("group", { name: "Full access for Mistral Vibe" });
    expect(box).toHaveTextContent("Recommended");
    expect(box).toHaveTextContent("While this is off, Mistral Vibe works with less:No commands.");
    expect(box).toHaveTextContent("What still works: Open Sourcebook's tools, its own folder, the skills, long answers, pictures.");
    expect(box).toHaveTextContent("On means Mistral Vibe can run commands anywhere on this computer as you, the same as when you use Mistral Vibe yourself, but with nobody approving each command.");
    await userEvent.click(access);
    expect(calls.filter((c) => c.method === "PATCH").at(-1)).toMatchObject({ path: "/v1/providers/vib", body: { open: true } });
    expect(await screen.findByRole("switch", { name: "Full access for Mistral Vibe" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("group", { name: "Full access for Mistral Vibe" })).toHaveTextContent("Mistral Vibe has full access.");
  });

  it("shows nothing for an agent held by a lock", async () => {
    renderApp("/welcome/providers", routes());
    await userEvent.click(await screen.findByRole("button", { name: "Connect Claude Code" }));
    await screen.findByRole("button", { name: "Disconnect Claude Code" });
    expect(screen.queryByRole("switch", { name: /Full access/ })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("lock");
  });
});

describe("step 2: voice", () => {
  const connectedSetup = setupOf({ providers: { connected: 1, ready: 1 }, voice: { set: false, skipped: false } });
  const noVoice = { ...sampleVoiceSetup, service: undefined, voice: undefined, from: "none" as const };

  it("shows the shared voice form and goes on without a voice, saying what that means", async () => {
    const routes = renderApp("/welcome/voice", engineWith(connectedSetup, found, { "GET /v1/voice": noVoice }));
    expect(await screen.findByText(/Without one, videos have no sound/)).toBeInTheDocument();
    expect(await screen.findByText("Pick one to see what it needs.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    const calls = routes.calls;
    await userEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(await screen.findByRole("heading", { name: "Share anonymous usage statistics?" })).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PUT" && c.path === "/v1/setup")?.body).toEqual({ voice: { skipped: true } });
    await userEvent.click(screen.getByRole("button", { name: "No thanks" }));
    expect(await screen.findByRole("heading", { name: "You're set up" })).toBeInTheDocument();
    expect(await screen.findByText(/no voice yet/)).toBeInTheDocument();
  });

  it("goes back to step 1", async () => {
    renderApp("/welcome/voice", engineWith(connectedSetup, found, { "GET /v1/voice": noVoice }));
    await userEvent.click(await screen.findByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { name: /Connect (the|your) coding agent/ })).toBeInTheDocument();
  });

  it("enables Next once a voice is in use", async () => {
    renderApp("/welcome/voice", engineWith(setupOf({ providers: { connected: 1, ready: 1 }, voice: { set: true, skipped: false } })));
    await waitFor(() => expect(screen.getByRole("button", { name: "Next" })).toBeEnabled());
  });
});

describe("step 3: share usage statistics", () => {
  const asked = setupOf({ providers: { connected: 1, ready: 1 }, voice: { set: true, skipped: false }, usage: { share: null } });

  it("is a step still to do until it is answered, and a person is brought back to it", () => {
    expect(needsSetup(asked)).toBe(true);
    expect(firstStep(asked)).toBe("share");
    expect(needsSetup({ ...asked, usage: { share: false } })).toBe(false);
    // An engine that does not ask yet is not held at a step it cannot answer.
    const older: SetupState = { done: asked.done, providers: asked.providers, voice: asked.voice };
    expect(needsSetup(older)).toBe(false);
  });

  it("asks with Share and No thanks the same size and weight, neither chosen", async () => {
    renderApp("/welcome/share", engineWith(asked));
    expect(await screen.findByRole("heading", { name: "Share anonymous usage statistics?" })).toBeInTheDocument();
    expect(screen.getByText("Only anonymous numbers: which features are used, and how many people use Open Sourcebook.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See exactly what is sent" })).toHaveAttribute("href", expect.stringContaining("/docs/privacy#"));
    const share = screen.getByRole("button", { name: "Share" });
    const no = screen.getByRole("button", { name: "No thanks" });
    // Share and No thanks look the same and neither is filled or chosen: neither is focused or pressed, and there is
    // no Next to go on without one.
    expect(share.className).toBe(no.className);
    expect(share.className).not.toContain("pbtn");
    expect(share.compareDocumentPosition(no) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(share).not.toHaveFocus();
    expect(no).not.toHaveFocus();
    expect(share).not.toHaveAttribute("aria-pressed");
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Skip/ })).not.toBeInTheDocument();
    expect(screen.getByText("Step 3 of 4")).toBeInTheDocument();
    expect(document.body.textContent?.toLowerCase()).not.toContain("help improve");
  });

  for (const [name, share] of [["Share", true], ["No thanks", false]] as const) {
    it(`${name} keeps the answer and moves on`, async () => {
      const { calls } = renderApp("/welcome/share", engineWith(asked));
      await userEvent.click(await screen.findByRole("button", { name }));
      expect(await screen.findByRole("heading", { name: "You're set up" })).toBeInTheDocument();
      expect(calls.find((c) => c.method === "PUT" && c.path === "/v1/setup")?.body).toEqual({ usage: { share } });
    });
  }
});

describe("step 4: try it", () => {
  const ready = setupOf({ providers: { connected: 2, ready: 2 }, voice: { set: false, skipped: false } });

  it("sums up what is set from what the engine says", () => {
    expect(summaryLine(2, false)).toBe("2 providers connected · no voice yet");
    expect(summaryLine(1, true)).toBe("1 provider connected · voice set");
  });

  it("marks setup done and opens a new project", async () => {
    const { calls } = renderApp("/welcome/try", engineWith(ready, { ...found, providers: found.providers.map((p) => ({ ...p, added: p.id !== "agy", enabled: p.id !== "agy" })) }, { "GET /v1/projects": { projects: [] } }));
    await userEvent.click(await screen.findByRole("button", { name: /New project/ }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT" && c.path === "/v1/setup")?.body).toEqual({ done: true }));
  });

  it("opens the example as the person's own project", async () => {
    const project = { id: "p1", title: "Example", settings: { example: "x" }, createdAt: "2026-11-12T10:00:00.000Z", updatedAt: "2026-11-12T10:00:00.000Z" };
    const { calls } = renderApp(
      "/welcome/try",
      engineWith(ready, { ...found, providers: found.providers.map((p) => ({ ...p, added: true, enabled: true })) }, { "GET /v1/projects": { projects: [] }, "POST /v1/projects/import": [201, project] }),
    );
    await userEvent.click(await screen.findByRole("button", { name: /Open the example/ }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT" && c.path === "/v1/setup")?.body).toEqual({ done: true }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path.startsWith("/v1/projects"))).toBe(true));
  });
});
