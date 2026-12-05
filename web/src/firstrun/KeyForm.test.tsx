import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiProvider } from "../app/api";
import type { ApiKeyView } from "../api/types";
import { baseRoutes, fakeEngine, type FakeRequest, type Handler } from "../test/fakeEngine";
import { KeyForm } from "./KeyForm";

const FAKE = "sk-or-v1-test-not-a-real-key";
const providers: ApiKeyView["providers"] = [
  { id: "openrouter", label: "OpenRouter", needsKey: true, keyUrl: "https://openrouter.ai/settings/keys" },
  { id: "deepseek", label: "DeepSeek", needsKey: true },
  { id: "opencode", label: "Free models to try (no key)", needsKey: false },
];
const runner = { name: "OpenCode", version: "2.4.5" };
const empty: ApiKeyView = { providers, setup: { state: "idle" }, runner };

/** A launcher whose key view walks through `steps` on each GET, and answers a save with `saved`. */
function launcher(steps: ApiKeyView[], saved: ApiKeyView) {
  let i = 0;
  return {
    "GET /launcher/api-key": () => steps[Math.min(i++, steps.length - 1)]!,
    "POST /launcher/api-key": () => saved,
    "DELETE /launcher/api-key": () => empty,
  } satisfies Record<string, Handler>;
}

function open(routes: Record<string, Handler>, onReady = () => undefined) {
  const engine = fakeEngine({ ...baseRoutes, ...routes });
  render(
    <ApiProvider client={engine.client}>
      <KeyForm onReady={onReady} pollMs={20} />
    </ApiProvider>,
  );
  return engine;
}

describe("using an API key", () => {
  it("saves a pasted key for the provider picked, waits while it is set up, and says when it is ready", async () => {
    const ready = vi.fn();
    const installing: ApiKeyView = { ...empty, saved: { provider: "deepseek", label: "DeepSeek" }, setup: { state: "installing", since: "2026-12-05T10:00:00.000Z" } };
    const done: ApiKeyView = { ...installing, setup: { state: "done" }, runner: { ...runner, installed: "2.4.5" } };
    const engine = open(launcher([empty, installing, done], installing), ready);
    await userEvent.selectOptions(await screen.findByLabelText("Who your key is from"), "deepseek");
    expect(screen.getByRole("button", { name: "Save key" })).toBeDisabled();
    const box = screen.getByLabelText("Your key");
    expect(box).toHaveAttribute("type", "password");
    await userEvent.type(box, FAKE);
    await userEvent.click(screen.getByRole("button", { name: "Save key" }));
    const post = engine.calls.find((c: FakeRequest) => c.method === "POST" && c.path === "/launcher/api-key")!;
    expect(post.body).toEqual({ provider: "deepseek", key: FAKE });
    expect(await screen.findByText(/Getting ready to use it/)).toBeInTheDocument();
    await waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Your DeepSeek key is saved on this computer.")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(FAKE);
  });

  it("links to where a key is made, and needs no key for the free models", async () => {
    const free: ApiKeyView = { ...empty, saved: { provider: "opencode", label: "Free models to try (no key)" }, setup: { state: "done" } };
    const engine = open(launcher([empty], free));
    expect(await screen.findByRole("link", { name: "Make one on OpenRouter" })).toHaveAttribute("href", "https://openrouter.ai/settings/keys");
    await userEvent.selectOptions(screen.getByLabelText("Who your key is from"), "opencode");
    expect(screen.queryByLabelText("Your key")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Use free models" }));
    expect(engine.calls.find((c: FakeRequest) => c.method === "POST")!.body).toEqual({ provider: "opencode" });
    expect(await screen.findByText("Using free models, no key.")).toBeInTheDocument();
  });

  it("names what runs it only under How it runs, and says a failed setup plainly with a way to try again", async () => {
    const failed: ApiKeyView = { ...empty, saved: { provider: "openrouter", label: "OpenRouter" }, setup: { state: "failed", message: "Setting up didn't finish. Check your internet connection and try again." } };
    const engine = open({ ...launcher([failed], failed), "POST /launcher/api-key/install": () => failed });
    expect(await screen.findByRole("alert")).toHaveTextContent("Setting up didn't finish.");
    expect(screen.getByText("How it runs")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(engine.calls.some((c: FakeRequest) => c.method === "POST" && c.path === "/launcher/api-key/install")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(engine.calls.some((c: FakeRequest) => c.method === "DELETE")).toBe(true);
    expect(await screen.findByRole("button", { name: "Save key" })).toBeInTheDocument();
  });
});
