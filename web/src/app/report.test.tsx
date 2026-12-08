import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ApiError } from "../api/errors";
import type { Provider, Providers } from "../api/types";
import { ErrorNotice } from "./Status";
import { buildReport, Failure, osName, reportBody, reportUrl } from "./report";

const providers = {
  connector: { configured: true, reachable: true },
  providers: [{ id: "claude", label: "Claude Code", added: true, enabled: true, state: "ready", headline: "", default: true, version: "2.1.0" } as Provider],
} as Providers;

const mac = { platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" };
// An error whose message holds a path, a source's title and a prompt.
const leaky = new ApiError(422, "source_unreadable", "Could not read /Users/me/Private/Lecture 7 - Tides.pdf: “explain my diagnosis”");

describe("Report this", () => {
  it("holds only the version, the operating system, the agent and the error's code", () => {
    const report = buildReport({ error: leaky, version: "0.3.1", providers, nav: mac });
    expect(report).toEqual({ version: "0.3.1", os: "macOS", agent: "claude 2.1.0", code: "source_unreadable (422)" });
    const url = decodeURIComponent(reportUrl(report).replace(/\+/g, " "));
    expect(url).toMatch(/^https:\/\/github\.com\/Mikiyas-Meles-Assefa\/opensourcebook\/issues\/new\?title=Error: source_unreadable \(422\)&body=/);
    for (const leak of ["/Users", "Private", "Lecture 7", "Tides", "diagnosis", "pdf", "Mozilla"]) expect(url).not.toContain(leak);
  });

  it("never takes a code, a version or an agent that is not a plain name", () => {
    const odd = new ApiError(500, "/Users/me/notes.txt", "x");
    const weird = { ...providers, providers: [{ ...providers.providers[0]!, id: "/Users/me/bin/agent", version: "1.0 /tmp/x" }] };
    expect(buildReport({ error: odd, version: "<script>", providers: weird, nav: mac })).toEqual({ version: "unknown", os: "macOS", agent: "none", code: "unknown (500)" });
    expect(buildReport({ error: new Error("Lecture 7 failed"), nav: mac }).code).toBe("app_error");
  });

  it("takes a failure the app names itself: its code and the agent it was about, each only when it is a plain name", () => {
    const report = buildReport({ error: new Failure("agent_install_offline", "qwen"), version: "0.3.1", providers, nav: mac });
    expect(report).toEqual({ version: "0.3.1", os: "macOS", agent: "claude 2.1.0", code: "agent_install_offline", about: "qwen" });
    expect(reportBody(report)).toContain("- Error code: agent_install_offline\n- About agent: qwen\n");
    expect(buildReport({ error: new Failure("/Users/me/x.log", "/tmp/agent"), nav: mac })).toMatchObject({ code: "unknown" });
    expect(buildReport({ error: new Failure("agent_sign_in_timeout", "/tmp/agent"), nav: mac }).about).toBeUndefined();
    expect(reportBody(buildReport({ error: leaky, nav: mac }))).not.toContain("About agent");
  });

  it("names the operating system only", () => {
    expect(osName({ platform: "Win32", userAgent: "x" })).toBe("Windows");
    expect(osName({ platform: "Linux x86_64", userAgent: "x" })).toBe("Linux");
    expect(osName({ platform: "iPhone", userAgent: "x" })).toBe("iOS");
  });

  it("shows exactly what goes before opening GitHub, under any error shown", async () => {
    render(<ErrorNotice error={leaky} />);
    await userEvent.click(screen.getByRole("button", { name: "Report this" }));
    const shown = document.querySelector(".report-this-box pre")!.textContent!;
    expect(shown).toBe(reportBody(buildReport({ error: leaky, version: import.meta.env.VITE_OSB_VERSION })));
    expect(shown).not.toContain("Lecture 7");
    const link = screen.getByRole("link", { name: "Open on GitHub" });
    expect(link.getAttribute("href")).toMatch(/^https:\/\/github\.com\/Mikiyas-Meles-Assefa\/opensourcebook\/issues\/new\?/);
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("moves focus to Open on GitHub, and back to Report this on Cancel or Escape", async () => {
    render(<ErrorNotice error={leaky} />);
    const button = screen.getByRole("button", { name: "Report this" });
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Open on GitHub" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("link", { name: "Open on GitHub" })).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    await userEvent.click(button);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("link", { name: "Open on GitHub" })).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });
});
