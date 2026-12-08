import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { ApiClient } from "../api/client";
import type { SetupState, UpdateView } from "../api/types";
import { Ctx } from "../app/context";
import { UpdatesProvider } from "../app/updates";
import { desktopUpdates, type UpdatesSource } from "../app/updatesSource";
import { UpdatesSection } from "../screens/settings/UpdatesSection";
import { en } from "../strings/en";
import { redesignRoutes, sampleSetup } from "../test/fakeEngine";
import { renderApp } from "../test/render";

const BODY = "Only anonymous numbers: which features are used, and how many people use Open Sourcebook.";
const setUp = (share: boolean | null): SetupState => ({ ...sampleSetup, done: true, usage: { share } });

describe("the one-time card for a copy set up before the question", () => {
  it("asks once with the same words and two answers, and goes once answered", async () => {
    const { calls } = renderApp("/inbox", { ...redesignRoutes, "GET /v1/setup": setUp(null) });
    const card = await screen.findByRole("complementary", { name: "Share anonymous usage statistics?" });
    expect(card).toHaveTextContent(BODY);
    expect(screen.getByRole("link", { name: "See exactly what is sent" })).toHaveAttribute("href", expect.stringContaining("/docs/privacy#"));
    const share = screen.getByRole("button", { name: "Share" });
    const no = screen.getByRole("button", { name: "No thanks" });
    // The same look for both, neither filled.
    expect(share.className).toBe(no.className);
    expect(share.className).not.toContain("pbtn");
    expect(share).not.toHaveFocus();
    expect(no).not.toHaveFocus();
    await userEvent.click(no);
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Share anonymous usage statistics?" })).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === "PUT" && c.path === "/v1/setup")?.body).toEqual({ usage: { share: false } });
  });

  it("keeps Share and goes", async () => {
    const { calls } = renderApp("/inbox", { ...redesignRoutes, "GET /v1/setup": setUp(null) });
    await screen.findByRole("complementary", { name: "Share anonymous usage statistics?" });
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Share anonymous usage statistics?" })).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === "PUT" && c.path === "/v1/setup")?.body).toEqual({ usage: { share: true } });
  });

  it("does not show once answered", async () => {
    const { calls } = renderApp("/inbox", { ...redesignRoutes, "GET /v1/setup": setUp(true) });
    await waitFor(() => expect(calls.some((c) => c.method === "GET" && c.path === "/v1/setup")).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("complementary", { name: "Share anonymous usage statistics?" })).not.toBeInTheDocument();
  });
});

function settings(view: UpdateView, setup: SetupState, more: Partial<UpdatesSource> = {}) {
  const sent: boolean[] = [];
  let state = setup;
  const client = {
    setup: async () => state,
    setUsageSharing: async (share: boolean) => {
      sent.push(share);
      state = { ...state, usage: { share } };
      return state;
    },
  } as unknown as ApiClient;
  const source: UpdatesSource = { view: async () => view, check: async () => view, apply: async () => view, ...more };
  render(
    <MemoryRouter>
      <Ctx.Provider value={{ client, formats: [], edgeKinds: [], refreshInbox: () => undefined }}>
        <UpdatesProvider source={source}>
          <UpdatesSection />
        </UpdatesProvider>
      </Ctx.Provider>
    </MemoryRouter>,
  );
  return { sent };
}

const desktop: UpdateView = { kind: "desktop", version: "0.3.1", current: "0.3.1", state: "current", canUpdate: false, auto: true };

describe("Settings › Updates", () => {
  it("Check for updates automatically is a switch, on by default, that turns the look in the background off", async () => {
    const asked: boolean[] = [];
    settings(desktop, setUp(false), { setAuto: async (on) => (asked.push(on), { ...desktop, auto: on }) });
    const auto = await screen.findByRole("switch", { name: "Check for updates automatically" });
    expect(auto).toHaveAttribute("aria-checked", "true");
    await userEvent.click(auto);
    expect(asked).toEqual([false]);
    await waitFor(() => expect(auto).toHaveAttribute("aria-checked", "false"));
    // Check for updates still looks by hand.
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeEnabled();
  });

  it("Share usage statistics is a switch with the same answer as setup's question", async () => {
    const { sent } = settings(desktop, setUp(null));
    const share = await screen.findByRole("switch", { name: "Share usage statistics" });
    // Not answered yet reads as off: nothing is sent.
    expect(share).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(BODY)).toBeInTheDocument();
    await userEvent.click(share);
    expect(sent).toEqual([true]);
    await waitFor(() => expect(share).toHaveAttribute("aria-checked", "true"));
    await userEvent.click(share);
    expect(sent).toEqual([true, false]);
  });
});

describe("the desktop app's bridge", () => {
  it("passes Check for updates automatically to the app", async () => {
    const asked: boolean[] = [];
    (globalThis as { opensourcebook?: unknown }).opensourcebook = {
      updates: { view: async () => desktop, check: async () => desktop, apply: async () => desktop, setAuto: async (on: boolean) => (asked.push(on), { ...desktop, auto: on }) },
    };
    try {
      expect((await desktopUpdates()!.setAuto!(false)).auto).toBe(false);
      expect(asked).toEqual([false]);
    } finally {
      delete (globalThis as { opensourcebook?: unknown }).opensourcebook;
    }
  });
});

describe("the words", () => {
  it("never ask to help improve anything", () => {
    expect(JSON.stringify(en).toLowerCase()).not.toContain("help improve");
  });
});
