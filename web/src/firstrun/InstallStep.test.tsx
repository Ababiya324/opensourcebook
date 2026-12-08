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
    ["a system with no install line for it", [{ agent: "qwen", label: "Qwen Code", system: "darwin", url: "https://example.test/docs", found: false, state: "unsupported" } as AgentInstallState], "Press Command and Space, type Terminal, press Return."],
    ["a web app run alone, with no launcher to ask", [[503, { error: "phone_unavailable", message: "No launcher." }] as [number, object]], "Open your terminal."],
    ["a launcher from before the button", [[404, { error: "not_found", message: "No." }] as [number, object]], "Open your terminal."],
  ])("shows the steps to run the line by hand, open, for %s, and no button", async (_name, steps, opening) => {
    open(launcher(steps));
    const list = await screen.findByRole("list", { name: "Steps to do it yourself" });
    await waitFor(() => expect(list).toHaveTextContent(opening));
    expect(screen.getByText("Install Qwen Code in a terminal:")).toBeInTheDocument();
    expect(list).toHaveTextContent(`Copy this line:${line}`);
    expect(list).toHaveTextContent("Paste it into the window that opened and press Return.");
    expect(list).toHaveTextContent("Wait until it stops and you can type again.");
    // The page's own list ends with coming back and Check again.
    expect(list).not.toHaveTextContent("Come back here");
    expect(within(list).getByRole("button", { name: "Copy" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Its install page" })).toHaveAttribute("href", "https://example.test/docs");
    expect(screen.queryByRole("button", { name: /Install|Do it yourself/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Do this on the computer Open Sourcebook runs on.")).not.toBeInTheDocument();
  });

  it("says first to do it on the computer Open Sourcebook runs on when the page is seen from another device", async () => {
    open(launcher([[403, { error: "this_computer_only", message: "This is done in the browser on the computer Open Sourcebook runs on." }]]));
    const away = await screen.findByText("Do this on the computer Open Sourcebook runs on.");
    const list = screen.getByRole("list", { name: "Steps to do it yourself" });
    expect(away.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(list).toHaveTextContent("Open your terminal.");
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

describe("a failed install", () => {
  const failed = (more: Partial<Extract<AgentInstallState, { state: "failed" }>> = {}): AgentInstallState => ({
    ...base,
    system: "darwin",
    found: false,
    state: "failed",
    message: `Installing Qwen Code did not finish. What it said is in /Users/me/.opensourcebook/logs/agent-qwen-install.log. You can run this yourself in a terminal: ${line}`,
    reason: "other",
    ...more,
  });

  it.each([
    ["offline", {}, "Qwen Code could not be downloaded. Check that this computer is online, then try again."],
    ["permission", {}, "The installer was not allowed to save Qwen Code on this computer."],
    ["missing-tool", { tool: "unzip" }, "The installer needs a program called unzip, which is not on this computer."],
    ["missing-tool", {}, "The installer needs a program that is not on this computer."],
    ["timeout", {}, "Installing Qwen Code took too long and was stopped."],
    ["other", {}, "Installing Qwen Code did not finish."],
  ] as const)("says why in plain words for %s %o", async (reason, more, words) => {
    open(launcher([failed({ reason, ...more })]));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(words);
    expect(alert).not.toHaveTextContent("/Users/me");
  });

  it("shows what the installer said only when asked, in a box behind a button that stays focused", async () => {
    const tail = "Downloading...\nerror: something went wrong";
    open(launcher([failed({ tail })]));
    const toggle = await screen.findByRole("button", { name: "Show what it said" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/something went wrong/)).not.toBeInTheDocument();
    toggle.focus();
    await userEvent.keyboard("{Enter}");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveTextContent("Hide what it said");
    expect(toggle).toHaveFocus();
    const said = screen.getByLabelText("What the installer said");
    expect(said.tagName).toBe("PRE");
    expect(said.textContent).toBe(tail);
    expect(toggle).toHaveAttribute("aria-controls", said.id);
    await userEvent.click(toggle);
    expect(screen.queryByLabelText("What the installer said")).not.toBeInTheDocument();
  });

  it("has no Show what it said when the installer printed nothing", async () => {
    open(launcher([failed()]));
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "Show what it said" })).not.toBeInTheDocument();
  });

  it("offers Report this with the reason's code and the agent, never what it said, a path or the line", async () => {
    open(launcher([failed({ reason: "missing-tool", tool: "unzip", tail: "bash: line 1: unzip: command not found\n/Users/me/secret" })]));
    await userEvent.click(await screen.findByRole("button", { name: "Report this" }));
    const body = document.querySelector(".report-this-box pre")!.textContent!;
    expect(body).toContain("- Error code: agent_install_missing_tool");
    expect(body).toContain("- About agent: qwen");
    for (const leak of ["unzip", "/Users", "secret", "curl", "example.test", ".log"]) expect(body).not.toContain(leak);
    const href = decodeURIComponent(screen.getByRole("link", { name: "Open on GitHub" }).getAttribute("href")!);
    for (const leak of ["unzip", "/Users", "curl"]) expect(href).not.toContain(leak);
  });

  it("orders the ways forward: Try again, the install page, then Do it yourself, closed until pressed", async () => {
    const installed = vi.fn();
    open(launcher([failed()]), installed);
    const again = await screen.findByRole("button", { name: "Install Qwen Code" });
    expect(again).toHaveTextContent("Try again");
    const page = screen.getByRole("link", { name: "Its install page" });
    const yourself = screen.getByRole("button", { name: "Do it yourself" });
    expect(again.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(page.compareDocumentPosition(yourself) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(yourself).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "Steps to do it yourself" })).not.toBeInTheDocument();
    await userEvent.click(yourself);
    expect(yourself).toHaveAttribute("aria-expanded", "true");
    expect(yourself).toHaveFocus();
    const list = screen.getByRole("list", { name: "Steps to do it yourself" });
    expect(yourself).toHaveAttribute("aria-controls", list.parentElement!.id);
    await userEvent.click(within(list).getByRole("button", { name: "Check again" }));
    expect(installed).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["darwin", "Press Command and Space, type Terminal, press Return.", "press Return."],
    ["win32", "Press the Windows key, type PowerShell, press Enter.", "press Enter."],
    ["linux", "Open your terminal.", "press Return."],
    ["freebsd", "Open your terminal.", "press Return."],
  ])("says how to open a terminal on the launcher's system, %s, whatever the browser's", async (system, opening, paste) => {
    open(launcher([failed({ system })]));
    await userEvent.click(await screen.findByRole("button", { name: "Do it yourself" }));
    const steps = within(screen.getByRole("list", { name: "Steps to do it yourself" })).getAllByRole("listitem");
    expect(steps.map((li) => li.textContent)).toEqual([opening, `Copy this line:${line}Copy`, `Paste it into the window that opened and ${paste}`, "Wait until it stops and you can type again.", "Come back here and press Check again.Check again"]);
  });
});
