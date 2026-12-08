import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiClient } from "../api/client";
import { ApiProvider } from "../app/api";
import type { AgentInstallState, Provider } from "../api/types";
import { baseRoutes, fakeEngine, redesignRoutes, sampleProviders, sampleSetup, type FakeRequest, type Handler } from "../test/fakeEngine";
import { renderApp } from "../test/render";
import { InstallStep } from "./InstallStep";

const mark = sampleProviders.providers[0]!.mark;
const line = "curl -fsSL https://example.test/install.sh | bash";
const missing = { added: false, enabled: false, headline: "", pick: "", models: [], efforts: [], id: "qwen", label: "Qwen Code", mark, state: "missing", install: { command: line, url: "https://example.test/docs" }, signIn: "qwen" } satisfies Provider;
const base = { agent: "qwen", label: "Qwen Code", url: "https://example.test/docs", command: line };
const since = "2026-12-07T10:00:00.000Z";

/** A launcher whose install of `qwen` is walked through `steps`: the first answer is the state, each later GET the next one. */
function launcher(steps: Array<AgentInstallState | [number, object]>, started: AgentInstallState = { ...base, state: "installing", since }) {
  let i = 0;
  return {
    "GET /launcher/agents/:id/install": () => steps[Math.min(i++, steps.length - 1)]!,
    "POST /launcher/agents/:id/install": () => started,
  } satisfies Record<string, Handler>;
}

function open(routes: Record<string, Handler>, onInstalled = () => undefined) {
  const engine = fakeEngine({ ...baseRoutes, ...routes });
  render(
    <ApiProvider client={engine.client}>
      <InstallStep p={missing} fallback={<span>Run this: {line}</span>} onInstalled={onInstalled} pollMs={20} />
    </ApiProvider>,
  );
  return engine;
}

describe("installing an agent with its own install line", () => {
  it("asks first, showing the exact line, and only then has the launcher run it; when done the page checks again", async () => {
    const installed = vi.fn();
    const engine = open(launcher([{ ...base, found: false, state: "idle" }, { ...base, state: "installing", since }, { ...base, found: true, state: "done" }]), installed);
    await userEvent.click(await screen.findByRole("button", { name: "Install Qwen Code" }));
    const ask = screen.getByRole("group", { name: "Install Qwen Code" });
    expect(ask).toHaveTextContent(`Install Qwen Code? This runs: ${line}`);
    expect(engine.calls.some((c) => c.method === "POST")).toBe(false);
    await userEvent.click(within(ask).getByRole("button", { name: "Yes, install" }));
    expect(engine.calls.filter((c) => c.method === "POST").map((c) => [c.path, c.body])).toEqual([["/launcher/agents/qwen/install", { confirm: true, command: line }]]);
    await waitFor(() => expect(installed).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("status")).toHaveTextContent("Installed. Now sign in to it.");
    expect(screen.queryByRole("button", { name: /Install/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Installs Qwen Code with its own installer.")).not.toBeInTheDocument();
  });

  it("puts focus on the yes when it asks, and back on Install when the ask goes", async () => {
    open(launcher([{ ...base, found: false, state: "idle" }]));
    await userEvent.click(await screen.findByRole("button", { name: "Install Qwen Code" }));
    expect(screen.getByRole("button", { name: "Yes, install" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Install Qwen Code" })).toHaveFocus();
  });

  it("runs nothing when the person cancels", async () => {
    const engine = open(launcher([{ ...base, found: false, state: "idle" }]));
    await userEvent.click(await screen.findByRole("button", { name: "Install Qwen Code" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Install Qwen Code" })).toBeEnabled();
    expect(engine.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("keeps Install off from the yes until the launcher answers, so it runs once", async () => {
    const engine = fakeEngine({ ...baseRoutes, ...launcher([{ ...base, found: false, state: "idle" }]) });
    let answer!: () => void;
    const held = new Promise<void>((r) => (answer = r));
    const slow = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") await held;
      return engine.fetch(input, init);
    }) as typeof fetch;
    render(
      <ApiProvider client={new ApiClient({ fetch: slow })}>
        <InstallStep p={missing} fallback={<span>Run this: {line}</span>} onInstalled={() => undefined} pollMs={20} />
      </ApiProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Install Qwen Code" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, install" }));
    expect(screen.getByRole("button", { name: "Install Qwen Code" })).toBeDisabled();
    answer();
    await waitFor(() => expect(engine.calls.filter((c) => c.method === "POST")).toHaveLength(1));
    expect(await screen.findByRole("button", { name: "Installing…" })).toBeDisabled();
  });

  it("says plainly what failed and the line to run yourself, and offers to try again", async () => {
    const failed: AgentInstallState = { ...base, found: false, state: "failed", message: `Installing Qwen Code did not finish. You can run this yourself in a terminal: ${line}` };
    open(launcher([{ ...base, found: false, state: "idle" }, failed], failed));
    await userEvent.click(await screen.findByRole("button", { name: "Install Qwen Code" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, install" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(`Installing Qwen Code did not finish. You can run this yourself in a terminal: ${line}`);
    expect(screen.getByRole("button", { name: "Install Qwen Code" })).toHaveTextContent("Try again");
  });

  it("says when it installed but is not seen yet, so the person checks again", async () => {
    open(launcher([{ ...base, found: false, state: "done" }]));
    expect(await screen.findByRole("status")).toHaveTextContent("Installed, but Open Sourcebook can't see it yet. Press Check again");
    expect(screen.queryByRole("button", { name: /Install/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Installs Qwen Code with its own installer.")).not.toBeInTheDocument();
  });

  it.each([
    ["a system with no install line for it", [{ agent: "qwen", label: "Qwen Code", url: "https://example.test/docs", found: false, state: "unsupported" } as AgentInstallState]],
    ["a web app run alone, with no launcher to ask", [[503, { error: "phone_unavailable", message: "No launcher." }] as [number, object]]],
    ["a launcher from before the button", [[404, { error: "not_found", message: "No." }] as [number, object]]],
  ])("keeps the line as before for %s, and shows no button", async (_name, steps) => {
    open(launcher(steps));
    await waitFor(() => expect(screen.getByText(`Run this: ${line}`)).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /Install/ })).not.toBeInTheDocument();
  });

  it("is on the agent step for an agent that is not found, and Check again then finds it", async () => {
    const routes = {
      ...redesignRoutes,
      "GET /v1/setup": { ...sampleSetup, done: false, providers: { connected: 0, ready: 0 }, voice: { set: false, skipped: false } },
      "GET /v1/providers": (req: FakeRequest) => ({ connector: { configured: true, reachable: true }, providers: [req.query.get("fresh") ? { ...missing, state: "signedOut" } : missing] }),
      ...launcher([{ ...base, found: false, state: "idle" }, { ...base, found: true, state: "done" }]),
    };
    const { calls } = renderApp("/welcome/providers", routes);
    const row = (await screen.findByText("Qwen Code", { selector: "b" })).closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: "How to connect Qwen Code" }));
    await userEvent.click(await within(row).findByRole("button", { name: "Install Qwen Code" }));
    await userEvent.click(within(row).getByRole("button", { name: "Yes, install" }));
    await waitFor(() => expect(row).toHaveTextContent("not signed in yet"), { timeout: 6000 });
    expect(calls.some((c) => c.path === "/v1/providers" && c.query.get("fresh"))).toBe(true);
  }, 10_000);

  it("is in Settings > Providers for an agent that is not found", async () => {
    renderApp("/settings?provider=qwen", {
      "GET /v1/providers": { connector: { configured: true, reachable: true, checkedAt: new Date().toISOString() }, providers: [{ ...missing, local: true, added: true, enabled: true, headline: "Not installed" }] },
      ...launcher([{ ...base, found: false, state: "idle" }]),
    });
    // Settings loads more first, so this takes a moment.
    expect(await screen.findByRole("button", { name: "Install Qwen Code" }, { timeout: 5000 })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Check again" })).toBeInTheDocument();
  }, 10_000);
});
