import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiProvider } from "../app/api";
import { fakeEngine, now } from "../test/fakeEngine";
import { AddSourcesDialog } from "./AddSources";
import { paperName } from "./paperName";

const added = (id: string, title: string, status: string) => ({
  source: { id, kind: "pdf", title, createdAt: now, updatedAt: now },
  extraction: { status },
  chunkCount: 1,
});

function setup(status = "ready") {
  const engine = fakeEngine({
    "POST /v1/uploads": [201, { upload: { id: "u1", contentType: "application/pdf", byteLength: 4, uploadedAt: now } }],
    "POST /v1/sources": [201, added("s1", "Notes", status)],
  });
  const onAdded = vi.fn();
  const onClose = vi.fn();
  render(
    <ApiProvider client={engine.client}>
      <AddSourcesDialog projectId="p1" projectTitle="Cell biology" onAdded={onAdded} onClose={onClose} />
    </ApiProvider>,
  );
  return { ...engine, onAdded, onClose };
}

test("names the project, adds a chosen file at once into it, shows where it stands, then hands it over", async () => {
  const { calls, onAdded } = setup();
  expect(screen.getByRole("dialog", { name: "Add sources to Cell biology" })).toBeInTheDocument();
  await userEvent.upload(screen.getByLabelText("Files"), new File(["%PDF"], "lecture8.pdf", { type: "application/pdf" }));
  expect(await screen.findByText("PDF · Read")).toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Adding" })).toBeInTheDocument();
  expect(calls.find((c) => c.path === "/v1/sources")?.body).toEqual({ uploadId: "u1", projectId: "p1" });
  await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
});

test("a source still being read says so, and a Google Drive link goes in as a link to the project", async () => {
  const { calls } = setup("pending");
  await userEvent.click(screen.getByRole("button", { name: "Google Drive" }));
  await userEvent.type(screen.getByLabelText("Google Drive link"), "https://drive.google.com/drive/folders/abc");
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(await screen.findByText("Google Drive link · Reading")).toBeInTheDocument();
  expect(calls.find((c) => c.path === "/v1/sources")?.body).toEqual({ url: "https://drive.google.com/drive/folders/abc", projectId: "p1" });
});

test("a paper's DOI or arXiv id goes in as typed through the Link field, for the engine to read", async () => {
  const { calls } = setup("pending");
  await userEvent.click(screen.getByRole("button", { name: "Link" }));
  await userEvent.type(screen.getByLabelText("Link"), "10.1038/nature12373");
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() => expect(calls.find((c) => c.path === "/v1/sources")?.body).toEqual({ url: "10.1038/nature12373", projectId: "p1" }));
  expect(paperName("arXiv:1706.03762")).toBe("arXiv:1706.03762");
  expect(paperName("1706.03762v2")).toBe("1706.03762v2");
  expect(paperName("zotero://select/library/items/ABCD2345")).toBe("zotero://select/library/items/ABCD2345");
  expect(paperName("example.com")).toBeUndefined();
});

test("Done and Escape both close it", async () => {
  const { onClose } = setup();
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(2);
});

test("the Link field says what a link reads as while it is typed, and the source is listed as that", async () => {
  setup("pending");
  await userEvent.click(screen.getByRole("button", { name: "Link" }));
  const field = screen.getByLabelText("Link");
  expect(field).toHaveAttribute("placeholder", "Web page, GitHub repo, arXiv ID, DOI, podcast, Dropbox, or Zotero link");
  await userEvent.type(field, "https://github.com/owner/repo");
  expect(screen.getByText("GitHub repo")).toBeInTheDocument();
  await userEvent.clear(field);
  await userEvent.type(field, "arXiv:1706.03762");
  expect(screen.getByText("arXiv paper")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(await screen.findByText("arXiv paper · Reading")).toBeInTheDocument();
});

test("What can I add? opens the four groups, and Escape closes them without closing the dialog", async () => {
  const { onClose } = setup();
  expect(screen.getByText("PDFs, docs, books, code, notes, chats, audio & video")).toBeInTheDocument();
  const toggle = screen.getByRole("button", { name: "What can I add?" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("Papers & code")).not.toBeInTheDocument();
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  for (const group of ["Documents & books", "Notes & chats", "Papers & code", "Web & media"]) expect(screen.getByText(group)).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(toggle).toHaveFocus();
  expect(onClose).not.toHaveBeenCalled();
});

test("the Paper tile takes a DOI as typed, and GitHub takes only GitHub links", async () => {
  const { calls } = setup("pending");
  await userEvent.click(screen.getByRole("button", { name: "GitHub" }));
  await userEvent.type(screen.getByLabelText("GitHub link"), "https://example.com/repo");
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(screen.getByRole("alert")).toHaveTextContent("That is not a GitHub link.");

  await userEvent.click(screen.getByRole("button", { name: "Paper" }));
  await userEvent.type(screen.getByLabelText("Paper"), "10.1038/nature12373");
  expect(screen.getByText("DOI")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(await screen.findByText("DOI · Reading")).toBeInTheDocument();
  expect(calls.find((c) => c.path === "/v1/sources")?.body).toEqual({ url: "10.1038/nature12373", projectId: "p1" });
});
