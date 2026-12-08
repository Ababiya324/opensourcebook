import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Provider } from "../api/types";
import { AgentAccess } from "./AgentAccess";

const agent = { id: "vibe", label: "Mistral Vibe", openSwitch: { on: false, limits: ["commands", "web"], keeps: ["tools"] } } as unknown as Provider;

describe("AgentAccess", () => {
  it("is off by default, and its name is the switch's label", async () => {
    const onChange = vi.fn();
    render(<AgentAccess provider={agent} onChange={onChange} />);
    expect(screen.getByRole("switch", { name: "Full access for Mistral Vibe" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("No commands.")).toBeInTheDocument();
    expect(screen.getByText("What still works: Open Sourcebook's tools.")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Full access"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("is one quiet line when a lock holds it", () => {
    render(<AgentAccess provider={{ ...agent, held: "box" }} onChange={() => undefined} />);
    expect(screen.getByText("Runs inside Open Sourcebook's lock.")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
});
