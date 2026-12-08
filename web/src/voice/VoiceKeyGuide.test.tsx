import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { VoiceSetup as Setup } from "../api/types";
import { type FakeRequest } from "../test/fakeEngine";
import { renderWithEngine } from "../test/renderWithEngine";
import { KEY_GUIDES } from "./keyGuides";
import { VoiceSetup } from "./VoiceSetup";

const hosted = (id: string, label: string) => ({ id, label, where: "hosted" as const, about: `${label} voices.`, needsKey: true, keyLabel: `Your ${label} key`, keyHelpUrl: `https://${id}.example/keys`, keySet: false, listsVoices: true, samples: true });
const local = { id: "kokoro", label: "On this computer", where: "local" as const, about: "A voice that runs here.", needsKey: false, installed: false, install: { command: "npm run voice:kokoro", folder: "services/scenes" }, listsVoices: true, samples: true };
const setup = (installed = false): Setup => ({ from: "none", services: [hosted("elevenlabs", "ElevenLabs"), hosted("speechify", "Speechify"), { ...local, installed }] });

describe.each([
  ["elevenlabs", "ElevenLabs"],
  ["speechify", "Speechify"],
])("getting a %s key", (id, label) => {
  it("shows what it costs with its prices page, the numbered steps with their pages, then the key field", async () => {
    renderWithEngine(<VoiceSetup start={id} />, { "GET /v1/voice": setup() });
    const guide = await screen.findByRole("region", { name: `Get a ${label} key` });
    expect(within(guide).getByRole("link", { name: `See ${label}'s prices` })).toHaveAttribute("href", KEY_GUIDES[id]!.pricingUrl);
    const steps = within(guide).getAllByRole("listitem");
    expect(steps).toHaveLength(KEY_GUIDES[id]!.steps.length + 1);
    expect(steps.at(-1)).toHaveTextContent("Paste it here");
    expect(within(guide).getByRole("link", { name: "Sign up" })).toHaveAttribute("href", KEY_GUIDES[id]!.steps[0]!.link!.url);
    expect(within(guide).getByRole("link", { name: "Open the API keys page" })).toHaveAttribute("href", KEY_GUIDES[id]!.steps[1]!.link!.url);
    expect(guide.textContent).not.toMatch(/terminal/i);
    expect(screen.getByLabelText(`Your ${label} key`)).toHaveAttribute("type", "password");
  });

  it("saves a pasted key as before, and the steps go once it is set", async () => {
    const typed = "test-key-not-real-1234";
    const { calls } = renderWithEngine(<VoiceSetup start={id} />, {
      "GET /v1/voice": setup(),
      "PUT /v1/voice/services/:service/key": (req: FakeRequest) => ({ service: { ...hosted(id, label), id: req.params.service, keySet: true, keyHint: "1234", health: { ok: true } } }),
    });
    await userEvent.type(await screen.findByLabelText(`Your ${label} key`), typed);
    await userEvent.click(screen.getByRole("button", { name: "Save and check" }));
    const sent = calls.filter((c) => c.method === "PUT" && c.path === `/v1/voice/services/${id}/key`);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toEqual({ key: typed });
    expect(await screen.findByText("1234")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: `Get a ${label} key` })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(typed);
  });
});

test("the free voice is offered beside the key with its Install button, and no terminal line", async () => {
  const { calls } = renderWithEngine(<VoiceSetup start="elevenlabs" />, {
    "GET /v1/voice": setup(),
    "POST /launcher/voices/:id/install": [202, { voice: "kokoro", state: "installing", since: "2026-12-08T00:00:00.000Z" }],
    "GET /launcher/voices/:id": { voice: "kokoro", state: "done" },
  });
  const free = await screen.findByRole("region", { name: "Or use the free voice" });
  expect(free).toHaveTextContent("\"On this computer\" runs on this computer. It needs no key and costs nothing.");
  expect(within(free).queryByText("npm run voice:kokoro")).not.toBeInTheDocument();
  await userEvent.click(within(free).getByRole("button", { name: "Install it" }));
  expect(calls.some((c) => c.method === "POST" && c.path === "/launcher/voices/kokoro/install")).toBe(true);
});

test("a free voice already installed is one press away", async () => {
  renderWithEngine(<VoiceSetup start="speechify" />, { "GET /v1/voice": setup(true) });
  const free = await screen.findByRole("region", { name: "Or use the free voice" });
  await userEvent.click(within(free).getByRole("button", { name: "Use the free voice" }));
  await vi.waitFor(() => expect(screen.getByRole("radio", { name: "On this computer" })).toHaveAttribute("aria-checked", "true"));
  expect(screen.queryByRole("region", { name: "Or use the free voice" })).not.toBeInTheDocument();
});
