import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client";
import type { Project } from "../api/types";
import { Ctx } from "../app/context";
import { DuplicateProject } from "./DuplicateProject";

const project = { id: "p1", title: "Tides" } as Project;

function show() {
  const duplicateProject = vi.fn(async () => ({ project: { ...project, id: "p2", title: "Tides (copy)" }, copied: { sources: 2, chats: 0 } }));
  const onDone = vi.fn();
  const client = { duplicateProject } as Partial<ApiClient> as ApiClient;
  render(
    <Ctx.Provider value={{ client, formats: [], edgeKinds: [], refreshInbox: () => undefined }}>
      <DuplicateProject project={project} onCancel={() => undefined} onDone={onDone} />
    </Ctx.Provider>,
  );
  return { duplicateProject, onDone };
}

describe("Duplicate project", () => {
  it("names the copy and leaves the chats out unless ticked", async () => {
    const { duplicateProject, onDone } = show();
    expect(screen.getByText("“Tides (copy)” is made with the same sources. Nothing in this project changes.")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Also copy the chats" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(duplicateProject).toHaveBeenCalledWith("p1", false);
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ project: expect.objectContaining({ id: "p2" }) }));
  });

  it("copies the chats too when ticked", async () => {
    const { duplicateProject } = show();
    await userEvent.click(screen.getByRole("checkbox", { name: "Also copy the chats" }));
    await userEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(duplicateProject).toHaveBeenCalledWith("p1", true);
  });
});
