import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ItemJob } from "../api/types";
import { now, redesignRoutes, sampleRemakeEngine, sampleSceneVideo, type FakeRequest } from "../test/fakeEngine";
import { renderApp } from "../test/render";

/**
 * Review this video (ReviewAfter.tsx): offered on a finished video that was never reviewed; a small sheet takes an
 * optional note for the maker and who reviews, and Review starts it once; it shows the review going on with Stop,
 * and after it the one before and the one after, each named, with a way to watch the other and keep this one.
 */
const project = { id: "p1", title: "Cell biology", settings: {}, createdAt: now, updatedAt: now };

function open() {
  const engine = sampleRemakeEngine();
  const state: { reviewing?: ItemJob; pair?: { before: string; after: string }; kept?: string; cancelEnds?: boolean } = {};
  const app = renderApp("/projects/p1?play=v1", {
    ...redesignRoutes,
    "GET /v1/projects/:id": { project },
    "GET /v1/projects": { projects: [project] },
    "GET /v1/projects/:id/sources": { sources: [] },
    "GET /v1/projects/:id/chats": { chats: [] },
    "GET /v1/skills": { skills: [], commands: [] },
    "GET /v1/threads": { threads: [] },
    ...engine.routes,
    "GET /v1/outputs/:id": (req: FakeRequest) => ({
      output: {
        ...sampleSceneVideo,
        id: req.params.id!,
        ...(state.pair && !state.kept ? { reviewPair: state.pair } : state.reviewing ? { reviewing: state.reviewing } : state.kept ? {} : { reviewsAfter: true }),
      },
    }),
    "POST /v1/outputs/:id/review": (req: FakeRequest) => {
      state.reviewing = { id: "rv1", status: "queued", stage: "queued", progress: 0, attempt: 1 };
      return [202, { job: { id: "rv1", status: "queued", stage: "queued", progress: 0 }, reviewOf: { outputId: req.params.id } }];
    },
    "POST /v1/jobs/:id/cancel": (req: FakeRequest) => {
      if (state.cancelEnds) state.reviewing = undefined;
      return { job: { id: req.params.id, status: "cancelled" } };
    },
    "POST /v1/outputs/:id/keep": (req: FakeRequest) => ((state.kept = req.params.id), { output: { id: req.params.id }, archived: "v2" }),
  });
  return { ...app, engine, state };
}

const reviews = (calls: FakeRequest[]) => calls.filter((c) => c.method === "POST" && c.path.endsWith("/review"));

test("Review this video opens a small sheet; the note is optional and goes with Review, who reviews defaults to the one that made it, and Cancel sends nothing", async () => {
  const { calls, state } = open();
  const playing = await screen.findByRole("complementary", { name: "Playing" });
  await userEvent.click(await within(playing).findByRole("button", { name: "Review this video" }));
  let sheet = within(playing).getByRole("dialog", { name: "Review this video" });
  expect(within(sheet).getByText("Optional. Only the maker reads this, not the viewer.")).toBeInTheDocument();
  expect(within(sheet).getByText(/^The one that made it/)).toBeInTheDocument();
  await userEvent.click(within(sheet).getByRole("button", { name: "Cancel" }));
  expect(within(playing).queryByRole("dialog")).not.toBeInTheDocument();
  expect(reviews(calls)).toHaveLength(0);

  await userEvent.click(within(playing).getByRole("button", { name: "Review this video" }));
  sheet = within(playing).getByRole("dialog", { name: "Review this video" });
  await userEvent.type(within(sheet).getByRole("textbox", { name: "Anything you want fixed?" }), "The second scene goes too fast");
  await userEvent.click(within(sheet).getByRole("button", { name: "Review" }));
  await waitFor(() => expect(reviews(calls)).toHaveLength(1));
  expect(reviews(calls)[0]).toMatchObject({ path: "/v1/outputs/v1/review", body: { note: "The second scene goes too fast" } });
  expect(await within(playing).findByText("Reviewing your video")).toBeInTheDocument();
  expect(within(playing).queryByRole("button", { name: "Review this video" })).not.toBeInTheDocument();

  // Read again while it runs; once done, the one before says so and offers the one after.
  state.reviewing = undefined;
  state.pair = { before: "v1", after: "v2" };
  const pair = await within(playing).findByRole("group", { name: "Before review" }, { timeout: 5000 });
  expect(within(pair).getByRole("button", { name: "Watch after review" })).toBeInTheDocument();
  await userEvent.click(within(pair).getByRole("button", { name: "Keep this one" }));
  await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === "/v1/outputs/v1/keep")).toBe(true));
  expect(await within(playing).findByText("Kept. The other one is put away.")).toBeInTheDocument();
});

test("with no note, Review sends nothing but the ask", async () => {
  const { calls } = open();
  const playing = await screen.findByRole("complementary", { name: "Playing" });
  await userEvent.click(await within(playing).findByRole("button", { name: "Review this video" }));
  await userEvent.click(within(playing).getByRole("button", { name: "Review" }));
  await waitFor(() => expect(reviews(calls)).toHaveLength(1));
  expect(reviews(calls)[0]!.body).toEqual({});
});

test("a reviewed video says it is the one after review, with the one before to watch", async () => {
  const { state } = open();
  state.pair = { before: "v0", after: "v1" };
  const playing = await screen.findByRole("complementary", { name: "Playing" });
  const pair = await within(playing).findByRole("group", { name: "After review" });
  expect(within(pair).getByRole("button", { name: "Watch before review" })).toBeInTheDocument();
  expect(within(playing).queryByRole("button", { name: "Review this video" })).not.toBeInTheDocument();
});

test("the sheet takes the focus when it opens", async () => {
  open();
  const playing = await screen.findByRole("complementary", { name: "Playing" });
  await userEvent.click(await within(playing).findByRole("button", { name: "Review this video" }));
  expect(within(playing).getByRole("textbox", { name: "Anything you want fixed?" })).toHaveFocus();
});

test("Escape in the reviewer picker closes only the picker, and the sheet stays", async () => {
  open();
  const playing = await screen.findByRole("complementary", { name: "Playing" });
  await userEvent.click(await within(playing).findByRole("button", { name: "Review this video" }));
  await userEvent.click(within(playing).getByRole("button", { name: "Change" }));
  await screen.findByRole("tab", { name: /Alpha Code/ });
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("tab", { name: /Alpha Code/ })).not.toBeInTheDocument());
  expect(within(playing).getByRole("dialog", { name: "Review this video" })).toBeInTheDocument();
});

test("a different reviewer shows by its name, Off is not offered, and the pick goes with Review", async () => {
  const { calls } = open();
  const playing = await screen.findByRole("complementary", { name: "Playing" });
  await userEvent.click(await within(playing).findByRole("button", { name: "Review this video" }));
  await userEvent.click(within(playing).getByRole("button", { name: "Change" }));
  expect(screen.queryByRole("tab", { name: /^Off/ })).not.toBeInTheDocument();
  await userEvent.click(await screen.findByRole("tab", { name: /Alpha Code/ }));
  await userEvent.click(screen.getByRole("option", { name: /A One/ }));
  await userEvent.click(screen.getByRole("button", { name: "Use this" }));
  const sheet = within(playing).getByRole("dialog", { name: "Review this video" });
  expect(within(sheet).getByText("Alpha Code · A One")).toBeInTheDocument();
  expect(within(sheet).queryByText(/alpha/)).not.toBeInTheDocument();
  await userEvent.click(within(sheet).getByRole("button", { name: "Review" }));
  await waitFor(() => expect(reviews(calls)).toHaveLength(1));
  expect(reviews(calls)[0]!.body).toEqual({ agent: "alpha", model: "a-one" });
});

test.each([
  ["once the engine has ended it", true],
  ["while the engine is still ending it", false],
])("Stop is not a failure: it goes back to the button, %s", async (_, ends) => {
  const { calls, state } = open();
  state.cancelEnds = ends;
  const playing = await screen.findByRole("complementary", { name: "Playing" });
  await userEvent.click(await within(playing).findByRole("button", { name: "Review this video" }));
  await userEvent.click(within(playing).getByRole("button", { name: "Review" }));
  await userEvent.click(await within(playing).findByRole("button", { name: "Stop" }));
  await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === "/v1/jobs/rv1/cancel")).toBe(true));
  expect(await within(playing).findByRole("button", { name: "Review this video" })).toBeInTheDocument();
  expect(within(playing).queryByText(/couldn't finish/)).not.toBeInTheDocument();
  expect(within(playing).queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
});
