import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiProvider } from "../app/api";
import type { AgentSignInState, Provider } from "../api/types";
import { redesignRoutes, sampleProviders, sampleSetup, baseRoutes, fakeEngine, type FakeRequest, type Handler } from "../test/fakeEngine";
import { renderApp } from "../test/render";
import { SignInStep } from "./SignInStep";

const mark = sampleProviders.providers[0]!.mark;
const claude = { added: false, enabled: false, headline: "", pick: "", models: [], efforts: [], id: "claude", label: "Claude Code", mark, state: "signedOut", signIn: "claude auth login" } satisfies Provider;
const since = "2026-11-28T10:00:00.000Z";

/** A launcher whose sign-in for `claude` is walked through `steps`: the first answer is the state, each later GET the next one. */
function launcher(steps: Array<AgentSignInState | [number, object]>, started: AgentSignInState = { agent: "claude", state: "waiting", since }) {
  let i = 0;
  return {
    "GET /launcher/agents/:id/sign-in": () => steps[Math.min(i++, steps.length - 1)]!,
    "POST /launcher/agents/:id/sign-in": () => started,
  } satisfies Record<string, Handler>;
}

function open(routes: Record<string, Handler>, onSignedIn = () => undefined) {
  const engine = fakeEngine({ ...baseRoutes, ...routes });
  render(
    <ApiProvider client={engine.client}>
      <SignInStep p={claude} onSignedIn={onSignedIn} pollMs={20} />
    </ApiProvider>,
  );
  return engine;
}

describe("signing in from the agent step", () => {
  it("has a Sign in button that starts the agent's own sign-in, waits for the browser, and tells the page when it is done", async () => {
    const signedIn = vi.fn();
    const engine = open(launcher([{ agent: "claude", state: "idle" }, { agent: "claude", state: "waiting", since, url: "https://claude.ai/oauth/x" }, { agent: "claude", state: "done" }]), signedIn);
    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(engine.calls.some((c) => c.method === "POST" && c.path === "/launcher/agents/claude/sign-in")).toBe(true);
    expect(await screen.findByRole("button", { name: "Waiting for your browser…" })).toBeDisabled();
    await waitFor(() => expect(signedIn).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("status")).toHaveTextContent("Signed in. Checking…");
    await new Promise((r) => setTimeout(r, 80));
    expect(signedIn).toHaveBeenCalledTimes(1);
  });

  it("offers the address the sign-in printed, for a browser that did not open", async () => {
    open(launcher([{ agent: "claude", state: "idle" }, { agent: "claude", state: "waiting", since, url: "https://claude.ai/oauth/x" }, { agent: "claude", state: "waiting", since, url: "https://claude.ai/oauth/x" }]));
    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    const link = await screen.findByRole("link", { name: "Open the sign-in page" });
    expect(link).toHaveAttribute("href", "https://claude.ai/oauth/x");
    expect(link).toHaveAttribute("rel", "noreferrer");
  });

  it("says plainly when the sign-in did not finish, with the terminal line from the launcher, and the button tries again", async () => {
    const failed: AgentSignInState = { agent: "claude", state: "failed", message: "The sign-in did not finish. You can run `claude auth login` in a terminal instead." };
    const engine = open(launcher([{ agent: "claude", state: "idle" }, failed], failed));
    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The sign-in did not finish. You can run `claude auth login` in a terminal instead.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(engine.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("offers one button per account when the agent can use several, and starts only the one picked", async () => {
    const choices = [{ id: "opencode", label: "OpenCode account" }, { id: "chatgpt", label: "ChatGPT" }];
    const engine = open(
      launcher([{ agent: "claude", choices, state: "idle" }, { agent: "claude", choices, state: "waiting", since, choice: "chatgpt" }], { agent: "claude", choices, state: "waiting", since, choice: "chatgpt" }),
    );
    expect(await screen.findByText("Pick the account Claude Code should use. Your browser opens to sign in.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in with OpenCode account" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Sign in" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sign in with ChatGPT" }));
    const posts = engine.calls.filter((c) => c.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({ choice: "chatgpt" });
    expect(await screen.findByRole("button", { name: "Waiting for your browser…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Sign in with/ })).not.toBeInTheDocument();
  });

  it("shows the ways again to try once more when the one picked failed", async () => {
    const choices = [{ id: "opencode", label: "OpenCode account" }, { id: "chatgpt", label: "ChatGPT" }];
    const failed: AgentSignInState = { agent: "claude", choices, state: "failed", message: "The sign-in did not finish. You can run `opencode auth login` in a terminal instead." };
    open(launcher([failed]));
    expect(await screen.findByRole("alert")).toHaveTextContent("The sign-in did not finish.");
    expect(screen.getByText("Pick an account to try again.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Sign in with / })).toHaveLength(2);
  });

  it("shows a code to enter on the sign-in page large, with a Copy button and the page's link beside it", async () => {
    const waiting: AgentSignInState = { agent: "claude", state: "waiting", since, url: "https://github.com/login/device", code: "WDJB-MJHT" };
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    open(launcher([{ agent: "claude", state: "idle" }, waiting], waiting));
    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    const group = await screen.findByRole("group", { name: "Sign-in code" });
    expect(within(group).getByText("WDJB-MJHT")).toHaveClass("fr-signin-code-box");
    expect(within(group).getByText("Your code for the sign-in page:")).toBeInTheDocument();
    expect(screen.getByText("Enter the code below on the sign-in page; this page notices by itself.")).toBeInTheDocument();
    const link = within(group).getByRole("link", { name: "Open the sign-in page" });
    expect(link).toHaveAttribute("href", "https://github.com/login/device");
    expect(screen.queryByText("The browser did not open?")).not.toBeInTheDocument();
    await userEvent.click(within(group).getByRole("button", { name: "Copy the code" }));
    expect(writeText).toHaveBeenCalledWith("WDJB-MJHT");
  });

  it.each([
    ["an agent whose sign-in asks something in a terminal", [{ agent: "claude", state: "unsupported" } as AgentSignInState]],
    ["a web app run alone, with no launcher to ask", [[503, { error: "phone_unavailable", message: "No launcher." }] as [number, object]]],
    ["a launcher from before the button", [[404, { error: "not_found", message: "No." }] as [number, object]]],
  ])("keeps the terminal command for %s, and shows no button", async (_name, steps) => {
    open(launcher(steps));
    await waitFor(() => expect(screen.getByText("claude auth login")).toBeInTheDocument());
    expect(screen.getByText(/Sign in once in a terminal/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sign in|Try again/ })).not.toBeInTheDocument();
  });

  it("is on the agent step for an agent that is installed but not signed in, and a finished sign-in checks the agents again", async () => {
    const routes = {
      ...redesignRoutes,
      "GET /v1/setup": { ...sampleSetup, done: false, providers: { connected: 0, ready: 0 }, voice: { set: false, skipped: false } },
      "GET /v1/providers": (req: FakeRequest) => ({ connector: { configured: true, reachable: true }, providers: [req.query.get("fresh") ? { ...claude, state: "ready" } : claude] }),
      "GET /launcher/setup-check": { rows: [{ id: "signin", label: "Agent sign-in", state: "missing", text: "Claude Code is installed but not signed in" }] },
      ...launcher([{ agent: "claude", state: "idle" }, { agent: "claude", state: "done" }]),
    };
    const { calls } = renderApp("/welcome/providers", routes);
    const row = (await screen.findByText("Claude Code", { selector: "b" })).closest("li")!;
    expect(row).toHaveTextContent("not signed in yet");
    await userEvent.click(await within(row).findByRole("button", { name: "Sign in" }));
    // The page asks how it is going every two seconds, so this takes a moment.
    await waitFor(() => expect(row).toHaveTextContent("Found on this computer, signed in"), { timeout: 6000 });
    expect(calls.some((c) => c.path === "/v1/providers" && c.query.get("fresh"))).toBe(true);
    expect(within(row).queryByRole("group")).not.toBeInTheDocument();
    // The list of what this computer needs looks again too, so it does not go on saying the sign-in is missing.
    await waitFor(() => expect(calls.filter((c) => c.path === "/launcher/setup-check").length).toBeGreaterThanOrEqual(2));
  }, 10_000);
});
