import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { UpdateView } from "../api/types";
import { UpdatesSection } from "../screens/settings/UpdatesSection";
import { Ctx } from "./context";
import { forgetThisComputer } from "./thisComputer";
import { TopBar } from "./TopBar";
import { UpdatesProvider } from "./updates";
import { desktopUpdates, splitReason, type UpdatesSource } from "./updatesSource";

const current: UpdateView = { kind: "install", version: "0.2.0", current: "0.2.0 of 2026-11-30", state: "current", checkedAt: "2026-11-30T10:00:00.000Z", canUpdate: false };
const available: UpdateView = {
  ...current,
  state: "available",
  latest: { version: "0.3.0", label: "0.3.0", notes: ["Videos in four styles with a world.", "Updates inside the app."], link: "https://github.com/o/r/blob/main/CHANGES.md" },
  canUpdate: true,
};

function show(options: { source?: UpdatesSource; client?: Partial<ApiClient>; reload?: () => void } = {}) {
  const app = { client: (options.client ?? {}) as ApiClient, formats: [], edgeKinds: [], refreshInbox: () => undefined };
  return render(
    <MemoryRouter>
      <Ctx.Provider value={app}>
        <UpdatesProvider {...(options.source ? { source: options.source } : {})} {...(options.reload ? { reload: options.reload } : {})}>
          <TopBar />
          <UpdatesSection />
        </UpdatesProvider>
      </Ctx.Provider>
    </MemoryRouter>,
  );
}

const topBar = () => document.querySelector<HTMLElement>(".topbar")!;

function source(first: UpdateView, more: Partial<UpdatesSource> = {}): UpdatesSource {
  return { view: async () => first, check: async () => first, apply: async () => first, ...more };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  forgetThisComputer();
  delete (globalThis as { opensourcebook?: unknown }).opensourcebook;
});

describe("updates inside the app", () => {
  it("Settings shows the version you have; with nothing newer there is no button at the top", async () => {
    show({ source: source(current) });
    expect(await screen.findByText("of 2026-11-30")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "This copy" })).toHaveTextContent("0.2.0of 2026-11-30");
    expect(screen.getByRole("status")).toHaveTextContent(/^You have the newest versionChecked /);
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Update available" })).not.toBeInTheDocument();
  });

  it("Check for updates looks now, and a newer version puts Update available at the top right", async () => {
    const check = vi.fn(async () => available);
    show({ source: source(current, { check }) });
    await userEvent.click(await screen.findByRole("button", { name: "Check for updates" }));
    expect(check).toHaveBeenCalledOnce();
    expect(await within(topBar()).findByRole("button", { name: "Update available" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("0.3.0 is out");
    expect(screen.getByRole("status")).toHaveTextContent("· 2 changes");
    expect(screen.getByRole("button", { name: "Update and restart" })).toBeEnabled();
  });

  it("the button opens what is new, and Update and restart starts the update", async () => {
    const apply = vi.fn(async (): Promise<UpdateView> => ({ ...available, state: "updating", canUpdate: false }));
    show({ source: source(available, { apply }) });
    await userEvent.click(await within(topBar()).findByRole("button", { name: "Update available" }));
    const dialog = screen.getByRole("dialog", { name: "Open Sourcebook 0.3.0 is out" });
    expect(within(dialog).getByText("You have 0.2.0 of 2026-11-30")).toBeInTheDocument();
    expect(within(dialog).getByText(/Your projects stay as they are\./)).toBeInTheDocument();
    expect(within(within(dialog).getByRole("list", { name: "What is new" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(available.latest!.notes);
    expect(within(dialog).getByRole("link", { name: "Everything that changed" })).toHaveAttribute("href", available.latest!.link);
    await userEvent.click(within(dialog).getByRole("button", { name: "Update and restart" }));
    expect(apply).toHaveBeenCalledOnce();
    expect(await within(dialog).findByText(/Open Sourcebook stops, updates and opens again by itself/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Update and restart" })).not.toBeInTheDocument();
    expect(within(topBar()).getByRole("button", { name: "Updating…" })).toBeInTheDocument();
  });

  it("a copy that cannot take the update as it is says why, offers Check again and no way round it", async () => {
    const check = vi.fn(async () => blockedView);
    const blockedView = { ...available, canUpdate: false, blocked: "This copy has changes of its own. Commit or stash them, then update." };
    show({ source: source(blockedView, { check }) });
    await userEvent.click(await within(topBar()).findByRole("button", { name: "Update available" }));
    const dialog = screen.getByRole("dialog", { name: "0.3.0 is out, but this copy can't update itself" });
    expect(within(dialog).getByText("This copy has changes of its own")).toBeInTheDocument();
    expect(within(dialog).getByText("Commit or stash them, then update.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Update and restart" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "See what is new" })).toHaveAttribute("href", available.latest!.link);
    await userEvent.click(within(dialog).getByRole("button", { name: "Check again" }));
    expect(check).toHaveBeenCalledOnce();
    await userEvent.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // Settings has no Update and restart for it either, only what is new.
    expect(screen.queryByRole("button", { name: "Update and restart" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "See what is new" })).toBeInTheDocument();
  });

  it("Settings starts the update from its own row", async () => {
    const apply = vi.fn(async (): Promise<UpdateView> => ({ ...available, state: "updating", canUpdate: false }));
    show({ source: source(available, { apply }) });
    await userEvent.click(await screen.findByRole("button", { name: "Update and restart" }));
    expect(apply).toHaveBeenCalledOnce();
    expect(await screen.findByText("Open Sourcebook opens again by itself when it is done.")).toBeInTheDocument();
  });

  it("an update that could not start says why, and one that stopped short says so", async () => {
    const failed: UpdateView = { ...available, run: { state: "failed", at: "2026-11-30T11:00:00.000Z", message: "The download was cut off." } };
    const apply = vi.fn(async (): Promise<UpdateView> => {
      throw new ApiError(409, "cannot_update", "There is no newer version to update to. Check for updates first.");
    });
    show({ source: source(failed, { apply }) });
    await userEvent.click(await within(topBar()).findByRole("button", { name: "Update failed" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("did not finish: The download was cut off.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Update and restart" }));
    expect(await within(dialog).findByText("There is no newer version to update to. Check for updates first.")).toBeInTheDocument();
  });

  it("a failed update with no newer version left shows Update failed and explains why without Update and restart", async () => {
    const failedOnly: UpdateView = { ...current, run: { state: "failed", at: "2026-11-30T11:00:00.000Z", message: "Could not build the web app." } };
    show({ source: source(failedOnly) });
    await userEvent.click(await within(topBar()).findByRole("button", { name: "Update failed" }));
    const dialog = screen.getByRole("dialog", { name: "The last update did not finish" });
    expect(within(dialog).getByRole("alert")).toHaveTextContent("did not finish: Could not build the web app.");
    expect(within(dialog).getByRole("button", { name: "Check again" })).toBeInTheDocument();
    expect(within(dialog).getAllByRole("button", { name: "Close" }).length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).queryByRole("button", { name: "Update and restart" })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Open Sourcebook closes while it updates/)).not.toBeInTheDocument();
  });

  it("when Update and restart fails without changing the version, it shows Update failed, does not reload, and stops fast polling", async () => {
    vi.useFakeTimers();
    let now: UpdateView = available;
    const reload = vi.fn();
    const view = vi.fn(async () => now);
    const apply = vi.fn(async (): Promise<UpdateView> => (now = { ...available, state: "updating", canUpdate: false }));
    show({ source: source(available, { view, apply }), reload });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    fireEvent.click(within(topBar()).getByRole("button", { name: "Update available" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Update and restart" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(within(topBar()).getByRole("button", { name: "Updating…" })).toBeInTheDocument();

    now = { ...current, run: { state: "failed", at: "2026-11-30T11:05:00.000Z", message: "The build failed." } };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    expect(reload).not.toHaveBeenCalled();
    expect(within(topBar()).getByRole("button", { name: "Update failed" })).toBeInTheDocument();
    const dialog = screen.getByRole("dialog", { name: "The last update did not finish" });
    expect(within(dialog).getByRole("alert")).toHaveTextContent("did not finish: The build failed.");

    const callsAfterFailure = view.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(view).toHaveBeenCalledTimes(callsAfterFailure);
  });

  it("once the update is done and the new version answers, the page loads again from it", async () => {
    let now: UpdateView = available;
    const reload = vi.fn();
    const apply = vi.fn(async (): Promise<UpdateView> => (now = { ...available, state: "updating", canUpdate: false }));
    show({ source: source(available, { view: async () => now, apply }), reload });
    await userEvent.click(await within(topBar()).findByRole("button", { name: "Update available" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Update and restart" }));
    await within(topBar()).findByRole("button", { name: "Updating…" });
    now = { ...current, version: "0.3.0", current: "0.3.0 of 2026-12-01" };
    await waitFor(() => expect(reload).toHaveBeenCalledOnce(), { timeout: 4_000 });
  });

  it("in a browser on this computer it asks the launcher, through the proxy", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ in: true, as: "browser" }));
    const updates = vi.fn(async () => available);
    show({ client: { updates, checkUpdates: async () => available, applyUpdate: async () => available } });
    expect(await within(topBar()).findByRole("button", { name: "Update available" })).toBeInTheDocument();
    expect(updates).toHaveBeenCalled();
  });

  it("on a paired phone it asks nothing and Settings says where it can be seen", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ in: true, as: "device" }));
    const updates = vi.fn(async () => available);
    show({ client: { updates } });
    expect(await screen.findByText("Only in the browser on the computer Open Sourcebook runs on.")).toBeInTheDocument();
    expect(updates).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Update available" })).not.toBeInTheDocument();
  });

  it("in the desktop app it asks the app, which says each change itself", async () => {
    let tell: ((view: UpdateView) => void) | undefined;
    const desktop: UpdateView = { ...current, kind: "desktop", current: "0.2.0 (abcdef1)" };
    (globalThis as { opensourcebook?: unknown }).opensourcebook = {
      updates: {
        view: async () => desktop,
        check: async () => ({ ...desktop, state: "checking" }),
        apply: async () => desktop,
        onChange: (listener: (view: UpdateView) => void) => {
          tell = listener;
          return () => (tell = undefined);
        },
      },
    };
    expect(desktopUpdates()).toBeDefined();
    const updates = vi.fn(async () => current);
    show({ client: { updates } });
    expect(await screen.findByText("abcdef1")).toBeInTheDocument();
    expect(updates).not.toHaveBeenCalled();
    act(() => tell?.({ ...desktop, ...available, kind: "desktop", current: "0.2.0 (abcdef1)" }));
    expect(await within(topBar()).findByRole("button", { name: "Update available" })).toBeInTheDocument();
  });

  it("a page outside the app's updates (a test, a bare bar) shows no button", () => {
    render(
      <MemoryRouter>
        <TopBar />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: "Update available" })).not.toBeInTheDocument();
  });

  it("a reason splits into a short title and the rest only when its first sentence is short", () => {
    expect(splitReason("This copy has changes of its own. Keep or undo them first.")).toEqual({ title: "This copy has changes of its own", rest: "Keep or undo them first." });
    expect(splitReason("One sentence only.")).toEqual({ rest: "One sentence only." });
    const long = `${"word ".repeat(30)}ends. More.`;
    expect(splitReason(long)).toEqual({ rest: long });
  });
});
