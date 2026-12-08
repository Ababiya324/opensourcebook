import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiProvider } from "../app/api";
import { fakeEngine, now, type FakeRequest } from "../test/fakeEngine";
import { AddSourcesDialog } from "./AddSources";

const added = (extra: Record<string, unknown> = {}) => ({
  source: { id: "s1", kind: "web", title: "A page", createdAt: now, updatedAt: now },
  extraction: { status: "ready", ...extra },
  chunkCount: 1,
});

/** The engine asks about the link (404 or 500) until it is sent with `useAnyway`. */
function setup(answer: (req: FakeRequest) => unknown) {
  const engine = fakeEngine({ "POST /v1/sources": answer });
  const onAdded = vi.fn();
  render(
    <ApiProvider client={engine.client}>
      <AddSourcesDialog projectId="p1" projectTitle="Biology" onAdded={onAdded} onClose={() => undefined} />
    </ApiProvider>,
  );
  return { ...engine, adds: () => engine.calls.filter((c) => c.method === "POST" && c.path === "/v1/sources"), onAdded };
}

async function addLink(url: string) {
  await userEvent.click(screen.getByRole("button", { name: "Link" }));
  await userEvent.type(screen.getByLabelText("Link"), url);
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
}

const asking = (code: string, status: number) => (req: FakeRequest) =>
  (req.body as { useAnyway?: boolean }).useAnyway ? [201, added()] : [409, { error: code, message: "asked", pageStatus: status }];

test("a page that came back as not found is asked about, and added when the person says use it anyway", async () => {
  const { adds, onAdded } = setup(asking("page_not_found", 404));
  await addLink("https://example.com/gone");
  expect(await screen.findByText("This page came back as not found. Use it anyway?")).toBeInTheDocument();
  expect(onAdded).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Use anyway" }));
  expect(await screen.findByText("Link · Read")).toBeInTheDocument();
  expect(adds().map((c) => c.body)).toEqual([
    { url: "https://example.com/gone", projectId: "p1" },
    { url: "https://example.com/gone", projectId: "p1", useAnyway: true },
  ]);
  await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
});

test("a page that came back with a server error is asked about, and not added when the person says no", async () => {
  const { adds, onAdded } = setup(asking("page_server_error", 500));
  await addLink("https://example.com/broken");
  expect(await screen.findByText("This page came back with a server error. Use it anyway?")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Don't add" }));
  expect(await screen.findByText("Link · Not added")).toBeInTheDocument();
  expect(adds()).toHaveLength(1);
  expect(onAdded).not.toHaveBeenCalled();
});

test("the question takes the focus to its first answer", async () => {
  setup(asking("page_not_found", 404));
  await addLink("https://example.com/gone");
  expect(await screen.findByRole("button", { name: "Don't add" })).toHaveFocus();
});

test("a working page is added at once, with no question", async () => {
  const { adds } = setup(() => [201, added()]);
  await addLink("https://example.com/fine");
  expect(await screen.findByText("Link · Read")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Use anyway" })).not.toBeInTheDocument();
  expect(adds()).toHaveLength(1);
});

test("a page from which only a little text could be read says so when it is added", async () => {
  setup(() => [201, added({ littleText: true })]);
  await addLink("https://example.com/app");
  expect(await screen.findByText("Only a little text could be read from this page. It may be built by scripts.")).toBeInTheDocument();
});
