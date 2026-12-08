import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { redesignRoutes } from "../test/fakeEngine";
import { renderApp } from "../test/render";

const sectionNav = () => screen.findByRole("navigation", { name: "Settings sections" });

test("one page with its sections on the left, What makes what first, and no spend anywhere", async () => {
  renderApp("/settings", redesignRoutes);
  const nav = await sectionNav();
  expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["What makes what", "Providers", "Voice", "Videos", "Library", "Backups", "Phone", "Reminders", "Appearance", "Updates", "Advanced"]);
  expect(within(nav).getByRole("link", { name: "What makes what" })).toHaveAttribute("aria-current", "page");
  expect(await screen.findByRole("region", { name: "What makes what" })).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/\$\d/);
});

test("each section opens by its hash, and a click on the left opens it", async () => {
  renderApp("/settings#voice", redesignRoutes);
  expect(await screen.findByRole("region", { name: "Voice" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "What makes what" })).not.toBeInTheDocument();
  await userEvent.click(within(await sectionNav()).getByRole("link", { name: "Appearance" }));
  expect(await screen.findByRole("region", { name: "Appearance" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Voice" })).not.toBeInTheDocument();
});

test("the older links still land: #providers, ?provider= and #phone", async () => {
  const first = renderApp("/settings#providers", redesignRoutes);
  expect(await screen.findByRole("region", { name: "Providers" })).toBeInTheDocument();
  first.unmount();
  const second = renderApp("/settings?provider=alpha", redesignRoutes);
  const section = await screen.findByRole("region", { name: "Providers" });
  expect(await within(section).findByRole("region", { name: "Alpha Code" })).toBeInTheDocument();
  second.unmount();
  renderApp("/settings#phone", { ...redesignRoutes, "GET /phone": { on: false, devices: [] } });
  expect(await screen.findByRole("region", { name: "Phone" })).toBeInTheDocument();
});

describe("on a phone", () => {
  afterEach(() => vi.unstubAllGlobals());
  function phoneWidth() {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width"), media: query, addEventListener() {}, removeEventListener() {} }));
  }

  test("Settings is a list: What makes what with each row's line, then every other section with its state in a word", async () => {
    phoneWidth();
    renderApp("/settings", { ...redesignRoutes, "GET /phone": { on: false, devices: [] } });
    const makers = await screen.findByRole("region", { name: "What makes what" });
    expect(within(makers).getByRole("button", { name: "Use one for all" })).toBeInTheDocument();
    const rows = within(makers).getAllByRole("button").filter((b) => b.textContent !== "Use one for all");
    expect(rows[0]).toHaveTextContent("The chat");
    expect(rows[1]).toHaveTextContent("videoZ Mid · medium");
    const more = screen.getByRole("region", { name: "More" });
    expect(within(more).getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Providers2 ready",
      "VoiceHosted A",
      "Videos",
      "Library",
      "Backups",
      expect.stringMatching(/^Phone/),
      expect.stringMatching(/^Reminders/),
      expect.stringMatching(/^Appearance/),
      "Updates",
      "Advanced",
    ]);
    expect(screen.queryByRole("navigation", { name: "Settings sections" })).not.toBeInTheDocument();
  });

  test("a section opens on its own page with a way back to the list", async () => {
    phoneWidth();
    renderApp("/settings#appearance", redesignRoutes);
    expect(await screen.findByRole("region", { name: "Appearance" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Settings" })).toHaveAttribute("href", "/settings");
  });

  test("tapping a row opens its choices, and each choice its own picker", async () => {
    phoneWidth();
    renderApp("/settings", redesignRoutes);
    const makers = await screen.findByRole("region", { name: "What makes what" });
    await userEvent.click(within(makers).getByRole("button", { name: /^video/ }));
    const sheet = screen.getByRole("dialog", { name: "video" });
    expect(sheet).toHaveTextContent("Made by Z Mid");
    expect(sheet).toHaveTextContent("Reviewed by: none");
    expect(sheet).toHaveTextContent("Voice: Hosted A");
    await userEvent.click(within(sheet).getByRole("button", { name: /Reviewed by: none/ }));
    expect(screen.getByRole("dialog", { name: "Reviewed by, for videos" })).toBeInTheDocument();
  });
});

// Providers

const claude = {
  id: "claude", label: "Claude Code", local: true, added: true, enabled: true, state: "ready", headline: "Ready", version: "2.1.3", default: true, defaultModel: "haiku", defaultEffort: "medium", workDefault: true, workDefaultModel: "sonnet", workDefaultEffort: "high", pick: "agent:claude",
  models: [
    { id: "haiku", pick: "agent:claude:haiku", label: "Haiku", shown: true, favorite: false },
    { id: "sonnet", pick: "agent:claude:sonnet", label: "Sonnet", shown: true, favorite: false },
    { id: "opus", pick: "agent:claude:opus", label: "Opus", shown: true, favorite: false },
  ],
  efforts: [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }, { id: "max", label: "Max" }],
};
const codex = { id: "codex", label: "Codex", local: true, added: true, enabled: true, state: "unavailable", headline: "Can't run yet", detail: "Open Sourcebook can't run Codex yet: it can't be started with its own shell turned off.", pick: "agent:codex", models: [], efforts: [] };
const pi = { id: "pi", label: "Pi", local: true, added: false, enabled: true, state: "missing", headline: "Not installed", detail: "Install Pi on your computer, then check again.", install: { command: "npm i -g pi-agent", url: "https://pi.example/install" }, signIn: "pi login", pick: "agent:pi", models: [], efforts: [] };
const listed = (...providers: object[]) => ({ connector: { configured: true, reachable: true, checkedAt: new Date().toISOString() }, providers });
const atProviders = "/settings#providers";

test("lists your providers A to Z beside the chosen one's state and models, with nothing marked as preferred", async () => {
  renderApp(atProviders, { "GET /v1/providers": listed(codex, claude, pi) });
  const section = await screen.findByRole("region", { name: "Providers" });
  expect(section).toHaveTextContent("Your own agents answer the chat and make things, on your computer, with your own sign-in or an API key you paste in. Open Sourcebook never holds their sign-ins.");
  const list = await within(section).findByRole("list", { name: "Your providers" });
  // Only the providers in the list, A to Z whatever order the engine sends; one not added waits under Add provider.
  expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringContaining("Claude Code"), expect.stringContaining("Codex")]);
  expect(list).not.toHaveTextContent(/default/i);
  expect(list).toHaveTextContent("Can't run yet. Open Sourcebook can't run Codex yet");
  expect(within(list).getByRole("switch", { name: "Use Claude Code" })).toHaveAttribute("aria-checked", "true");
  expect(section).toHaveTextContent("Checked just now");
  const models = within(section).getByRole("list", { name: "Claude Code models" });
  expect(within(models).getByRole("switch", { name: "Show Opus in the pickers" })).toHaveAttribute("aria-checked", "true");
  expect(models).toHaveTextContent("haikudefault");
  expect(models).toHaveTextContent("sonnetwork default");
  const effort = within(section).getByRole("region", { name: "Effort" });
  expect(effort).toHaveTextContent("For longer work it defaults to high.");
  expect(within(effort).getByRole("link", { name: "What makes what" })).toHaveAttribute("href", "/settings#makers");
});

test("turns a provider off, hides and stars a model, keeping what the engine answers", async () => {
  const off = { ...claude, models: [claude.models[0], claude.models[1], { ...claude.models[2], shown: false }] };
  const { calls } = renderApp(atProviders, {
    "GET /v1/providers": listed(claude, codex),
    "PATCH /v1/providers/:id": (req: { params: Record<string, string>; body: unknown }) => listed(off, req.params.id === "codex" ? { ...codex, enabled: false } : codex),
  });
  const section = await screen.findByRole("region", { name: "Providers" });
  await userEvent.click(await within(section).findByRole("switch", { name: "Show Opus in the pickers" }));
  expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ hiddenModels: ["opus"] });
  expect(await within(section).findByRole("switch", { name: "Show Opus in the pickers" })).toHaveAttribute("aria-checked", "false");
  await userEvent.click(within(section).getByRole("button", { name: "Star Haiku" }));
  expect(calls.filter((c) => c.method === "PATCH").at(-1)).toMatchObject({ path: "/v1/providers/claude", body: { favoriteModels: ["haiku"] } });
  await userEvent.click(within(section).getByRole("button", { name: "Turn all off" }));
  expect(calls.filter((c) => c.method === "PATCH").at(-1)).toMatchObject({ path: "/v1/providers/claude", body: { hiddenModels: ["haiku", "sonnet", "opus"] } });
  await userEvent.type(within(section).getByRole("searchbox", { name: "Filter models" }), "zzz");
  expect(within(section).getByText(/No model matches/)).toBeInTheDocument();
  await userEvent.click(within(section).getByRole("switch", { name: "Use Codex" }));
  expect(calls.filter((c) => c.method === "PATCH").at(-1)).toMatchObject({ path: "/v1/providers/codex", body: { enabled: false } });
  expect(await within(section).findByRole("switch", { name: "Use Codex" })).toHaveAttribute("aria-checked", "false");
});

test("shows a signed-out provider's sign-in line in its steps, and checks again fresh", async () => {
  const { calls } = renderApp("/settings?provider=claude", {
    "GET /v1/providers": listed({ ...claude, state: "signedOut", headline: "Not signed in", detail: "Run this on your computer, then check again.", signIn: "claude auth login" }),
  });
  const section = await screen.findByRole("region", { name: "Providers" });
  const how = await within(section).findByRole("list", { name: "How to connect Claude Code" });
  expect(within(how).getByRole("list", { name: "Steps to do it yourself" })).toHaveTextContent("Copy this line:claude auth login");
  await userEvent.click(within(section).getByRole("button", { name: "Check again" }));
  expect(calls.some((c) => c.method === "GET" && c.path === "/v1/providers" && c.query.get("fresh") === "1")).toBe(true);
});

test("a signed-out provider has a Sign in button where the launcher can start its sign-in, and a finished sign-in checks again fresh", async () => {
  let step = 0;
  const { calls } = renderApp("/settings?provider=claude", {
    "GET /v1/providers": listed({ ...claude, state: "signedOut", headline: "Not signed in", detail: "Run this on your computer, then check again.", signIn: "claude auth login" }),
    "GET /launcher/agents/:id/sign-in": () => (step++ === 0 ? { agent: "claude", state: "idle" } : { agent: "claude", state: "done" }),
    "POST /launcher/agents/:id/sign-in": { agent: "claude", state: "waiting", since: "2026-11-28T10:00:00.000Z" },
  });
  const section = await screen.findByRole("region", { name: "Providers" });
  const how = await within(section).findByRole("list", { name: "How to connect Claude Code" });
  await userEvent.click(await within(how).findByRole("button", { name: "Sign in" }));
  expect(calls.some((c) => c.method === "POST" && c.path === "/launcher/agents/claude/sign-in")).toBe(true);
  await vi.waitFor(() => expect(calls.some((c) => c.method === "GET" && c.path === "/v1/providers" && c.query.get("fresh") === "1")).toBe(true), { timeout: 4000 });
});

test("a signed-out provider shows the steps to run its sign-in line by hand where the launcher cannot start its sign-in", async () => {
  renderApp("/settings?provider=claude", {
    "GET /v1/providers": listed({ ...claude, state: "signedOut", headline: "Not signed in", signIn: "claude auth login" }),
    "GET /launcher/agents/:id/sign-in": { agent: "claude", state: "unsupported" },
  });
  const section = await screen.findByRole("region", { name: "Providers" });
  const how = await within(section).findByRole("list", { name: "How to connect Claude Code" });
  await new Promise((r) => setTimeout(r, 50));
  const steps = within(how).getByRole("list", { name: "Steps to do it yourself" });
  expect(steps).toHaveTextContent("Copy this line:claude auth login");
  expect(steps).toHaveTextContent("Follow what it asks.");
  expect(within(how).getByRole("button", { name: /Copy/ })).toBeInTheDocument();
  expect(within(section).getAllByRole("button", { name: "Check again" })).toHaveLength(1);
  expect(within(how).queryByRole("button", { name: "Sign in" })).not.toBeInTheDocument();
});

test("one that can't tell whether it is signed in says so, offers its sign-in without asking for it, and is still offered", async () => {
  const gemini = { ...claude, id: "gemini", label: "Gemini CLI", default: false, workDefault: false, state: "ready", signInUnknown: true, headline: "Installed. Can't tell if it is signed in.", detail: "x", signIn: "gemini", pick: "agent:gemini" };
  renderApp("/settings?provider=gemini", {
    "GET /v1/providers": listed(gemini),
    "GET /launcher/agents/:id/sign-in": { agent: "gemini", state: "idle" },
  });
  const section = await screen.findByRole("region", { name: "Providers" });
  expect(await within(section).findByRole("region", { name: "Status" })).toHaveTextContent("Installed. Can't tell if it is signed in.");
  expect(within(section).queryByRole("region", { name: "Account" })).not.toBeInTheDocument();
  const how = await within(section).findByRole("list", { name: "How to connect Gemini CLI" });
  expect(section).toHaveTextContent("It may answer as it is. If it says it isn't signed in, sign in to Gemini CLI, then check again.");
  expect(await within(how).findByRole("button", { name: "Sign in" })).toBeInTheDocument();
  expect(how).not.toHaveTextContent("Install it");
  // Its models are still offered.
  expect(within(section).getByRole("region", { name: "Models" })).toHaveTextContent("Haiku");
});

test("a signed-out agent whose sign-in is only in its own terminal shows that line by hand", async () => {
  const qwen = { ...claude, id: "qwen", label: "Qwen Code", default: false, workDefault: false, state: "signedOut", headline: "Not signed in", detail: "Run this on your computer, then check again.", signIn: "qwen", pick: "agent:qwen", models: [] };
  renderApp("/settings?provider=qwen", {
    "GET /v1/providers": listed(qwen),
    "GET /launcher/agents/:id/sign-in": { agent: "qwen", state: "unsupported" },
  });
  const section = await screen.findByRole("region", { name: "Providers" });
  const how = await within(section).findByRole("list", { name: "How to connect Qwen Code" });
  await new Promise((r) => setTimeout(r, 50));
  expect(within(how).getByRole("list", { name: "Steps to do it yourself" })).toHaveTextContent("Copy this line:qwen");
});

test("a ready provider says how it answers when its adapter says, else that it is signed in", async () => {
  const note = "Answers with the OpenAI API key in Open Sourcebook's connector settings, billed to that key, as Codex is not signed in.";
  renderApp("/settings?provider=codex", { "GET /v1/providers": listed(claude, { ...codex, state: "ready", headline: "Ready", detail: note }) });
  const section = await screen.findByRole("region", { name: "Providers" });
  expect(await within(section).findByRole("region", { name: "Account" })).toHaveTextContent(note);
  expect(section).not.toHaveTextContent("Signed in on your computer");
});

const opencode = { ...pi, id: "opencode", label: "OpenCode", added: true, state: "ready", headline: "Ready", signIn: "opencode auth login", models: [] };
const ways = [{ id: "opencode", label: "OpenCode account" }, { id: "chatgpt", label: "ChatGPT" }, { id: "github-copilot", label: "GitHub Copilot" }];

test("a ready provider the launcher can sign in to other accounts has an optional Accounts section, and a finished sign-in checks again fresh", async () => {
  let step = 0;
  const { calls } = renderApp("/settings?provider=opencode", {
    "GET /v1/providers": listed(claude, opencode),
    "GET /launcher/agents/:id/sign-in": () => (step++ === 0 ? { agent: "opencode", choices: ways, state: "idle" } : { agent: "opencode", choices: ways, state: "done" }),
    "POST /launcher/agents/:id/sign-in": { agent: "opencode", choices: ways, state: "waiting", since: "2026-11-28T10:00:00.000Z", choice: "chatgpt" },
  });
  const section = await screen.findByRole("region", { name: "Providers" });
  const accounts = await within(section).findByRole("region", { name: "Accounts" });
  expect(accounts).toHaveTextContent("Signing in is optional: each account you sign in to adds its models to OpenCode.");
  expect(within(accounts).getAllByRole("button").map((b) => b.textContent)).toEqual(["Sign in with OpenCode account", "Sign in with ChatGPT", "Sign in with GitHub Copilot"]);
  expect(section).not.toHaveTextContent("Sign in once in a terminal");
  await userEvent.click(within(accounts).getByRole("button", { name: "Sign in with ChatGPT" }));
  expect(calls.filter((c) => c.method === "POST")).toMatchObject([{ path: "/launcher/agents/opencode/sign-in", body: { choice: "chatgpt" } }]);
  await vi.waitFor(() => expect(calls.some((c) => c.method === "GET" && c.path === "/v1/providers" && c.query.get("fresh") === "1")).toBe(true), { timeout: 4000 });
});

test("a ready provider whose sign-in ended before is not checked again, nor shown how it ended, just for being shown", async () => {
  for (const ended of [{ state: "done" }, { state: "failed", message: "The sign-in did not finish." }]) {
    const { calls, unmount } = renderApp("/settings?provider=opencode", {
      "GET /v1/providers": listed(opencode),
      "GET /launcher/agents/:id/sign-in": { agent: "opencode", choices: ways, ...ended },
    });
    const accounts = await within(await screen.findByRole("region", { name: "Providers" })).findByRole("region", { name: "Accounts" });
    await new Promise((r) => setTimeout(r, 50));
    expect(accounts).toHaveTextContent("Signing in is optional");
    expect(within(accounts).queryByRole("status")).not.toBeInTheDocument();
    expect(within(accounts).queryByRole("alert")).not.toBeInTheDocument();
    expect(calls.some((c) => c.path === "/v1/providers" && c.query.get("fresh") === "1")).toBe(false);
    unmount();
  }
});

test("the Accounts section shows an account already connected, offers adding another quietly, and the others' Sign in buttons", async () => {
  const known = [{ ...ways[0]!, connected: [{ label: "Personal" }] }, { ...ways[1]!, connected: [] }, ways[2]!];
  const { calls } = renderApp("/settings?provider=opencode", {
    "GET /v1/providers": listed(opencode),
    "GET /launcher/agents/:id/sign-in": { agent: "opencode", choices: known, state: "idle" },
    "POST /launcher/agents/:id/sign-in": { agent: "opencode", choices: known, state: "waiting", since: "2026-11-28T10:00:00.000Z", choice: "opencode" },
  });
  const accounts = await within(await screen.findByRole("region", { name: "Providers" })).findByRole("region", { name: "Accounts" });
  expect(await within(accounts).findByRole("listitem")).toHaveTextContent(/OpenCode account.*Connected.*Personal/);
  expect(within(accounts).getAllByRole("button").map((b) => b.textContent)).toEqual(["Add another account", "Sign in with ChatGPT", "Sign in with GitHub Copilot"]);
  await userEvent.click(within(accounts).getByRole("button", { name: "Add another account with OpenCode account" }));
  expect(calls.filter((c) => c.method === "POST")).toMatchObject([{ path: "/launcher/agents/opencode/sign-in", body: { choice: "opencode" } }]);
});

test("a ready provider with one way to sign in, or none the launcher can start, shows no Accounts section", async () => {
  for (const answer of [{ agent: "opencode", state: "idle" }, { agent: "opencode", state: "unsupported" }, [404, { error: "not_found", message: "x" }]]) {
    const { unmount } = renderApp("/settings?provider=opencode", { "GET /v1/providers": listed(opencode), "GET /launcher/agents/:id/sign-in": answer });
    const section = await screen.findByRole("region", { name: "Providers" });
    await within(section).findByRole("region", { name: "Models" });
    await new Promise((r) => setTimeout(r, 50));
    expect(within(section).queryByRole("region", { name: "Accounts" })).not.toBeInTheDocument();
    expect(section).not.toHaveTextContent("opencode auth login");
    unmount();
  }
});

test("full access: a switch, off and recommended, for an agent nothing holds, that saves; one quiet line for a held one", async () => {
  const vibe = { ...pi, id: "vibe", label: "Mistral Vibe", added: true, state: "ready", headline: "Ready", openSwitch: { on: false, limits: ["commands", "web", "sources"], keeps: ["tools", "folder"] } };
  const { calls } = renderApp("/settings?provider=vibe", {
    "GET /v1/providers": listed({ ...claude, held: "own" }, vibe),
    "PATCH /v1/providers/:id": () => listed({ ...claude, held: "own" }, { ...vibe, openSwitch: { ...vibe.openSwitch, on: true } }),
  });
  const section = await screen.findByRole("region", { name: "Providers" });
  const access = await within(section).findByRole("region", { name: "Access" });
  expect(access).toHaveTextContent("Full accessRecommended");
  expect(access).toHaveTextContent("No commands.No web.It can't open the original sources, such as the PDF and its pictures.");
  expect(access).toHaveTextContent("What still works: Open Sourcebook's tools, its own folder.");
  await userEvent.click(within(access).getByRole("switch", { name: "Full access for Mistral Vibe" }));
  expect(calls.filter((c) => c.method === "PATCH").at(-1)).toMatchObject({ path: "/v1/providers/vibe", body: { open: true } });
  expect(await within(section).findByRole("switch", { name: "Full access for Mistral Vibe" })).toHaveAttribute("aria-checked", "true");

  await userEvent.click(within(section).getByRole("button", { name: /Claude Code/ }));
  const held = await within(section).findByRole("region", { name: "Access" });
  expect(held).toHaveTextContent("Runs inside its own lock.");
  expect(within(held).queryByRole("switch")).not.toBeInTheDocument();
});

test("adds a provider in two steps, with how to connect one that isn't installed, and removes one", async () => {
  const { calls } = renderApp(atProviders, {
    "GET /v1/providers": listed(claude, codex, pi),
    "PATCH /v1/providers/:id": (req: { params: Record<string, string>; body: unknown }) =>
      req.params.id === "pi" ? listed(claude, codex, { ...pi, added: true }) : listed({ ...claude, added: false }, codex, pi),
  });
  const section = await screen.findByRole("region", { name: "Providers" });
  await userEvent.click(await within(section).findByRole("button", { name: "Add provider" }));
  const dialog = screen.getByRole("dialog", { name: "Add provider" });
  expect(dialog).toHaveTextContent("Connect an agent on your computer to answer and make things with your own account.");
  expect(within(dialog).getAllByRole("radio").map((r) => r.textContent)).toEqual([expect.stringContaining("Pi")]);
  await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));
  expect(dialog).toHaveTextContent("Install Pi on your computer, then check again.");
  const how = within(dialog).getByRole("list", { name: "How to connect Pi" });
  expect(how).toHaveTextContent("npm i -g pi-agent");
  expect(how).toHaveTextContent("pi login");
  expect(within(how).getByRole("link", { name: "Its install page" })).toHaveAttribute("href", "https://pi.example/install");
  expect(dialog).toHaveTextContent("You can add it now and sign in later.");
  await userEvent.click(within(dialog).getByRole("button", { name: "Add Pi" }));
  expect(calls.filter((c) => c.method === "PATCH").at(-1)).toMatchObject({ path: "/v1/providers/pi", body: { added: true, enabled: true } });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(await within(section).findByRole("region", { name: "Pi" })).toBeInTheDocument();
  await userEvent.click(within(section).getByRole("button", { name: "Remove from your providers" }));
  expect(calls.filter((c) => c.method === "PATCH").at(-1)?.body).toEqual({ added: false });
});

test("Add provider is off when every agent is already in the list", async () => {
  renderApp(atProviders, { "GET /v1/providers": listed(claude) });
  const section = await screen.findByRole("region", { name: "Providers" });
  expect(await within(section).findByRole("button", { name: "Add provider" })).toBeDisabled();
});

test("says plainly when the agent's connector is not running, and when none is set up", async () => {
  const first = renderApp(atProviders, { "GET /v1/providers": { connector: { configured: true, reachable: false }, providers: [] } });
  expect(await within(await screen.findByRole("region", { name: "Providers" })).findByText(/Start Open Sourcebook's connector on your computer/)).toBeInTheDocument();
  first.unmount();
  renderApp(atProviders, { "GET /v1/providers": { connector: { configured: false, reachable: false }, providers: [] } });
  expect(await within(await screen.findByRole("region", { name: "Providers" })).findByText(/No agent is connected to this engine/)).toBeInTheDocument();
});

test("says when the engine could not be asked about providers", async () => {
  renderApp(atProviders, { "GET /v1/providers": [500, { error: "x", message: "x" }] });
  expect(await screen.findByText("Couldn't ask the engine about your providers.")).toBeInTheDocument();
});
