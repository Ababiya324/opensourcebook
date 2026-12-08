import { afterEach, beforeEach, describe, test, vi } from "vitest";
import { forgetThisComputer } from "../app/thisComputer";
import { ICONS } from "../design/icons";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { formats, now } from "../test/fakeEngine";
import { renderApp } from "../test/render";

const project = (id: string, title: string, category?: string, settings: Record<string, string> = {}) => ({
  id, title, settings, createdAt: now, updatedAt: now, ...(category ? { category } : {}),
});

const routes = {
  "GET /v1/projects": { projects: [project("p1", "Calculus I", "math"), project("p2", "Untitled")] },
  "GET /v1/projects/:id": ({ params, query }: { params: Record<string, string>; query: URLSearchParams }) => ({
    project: params.id === "p1" ? project("p1", "Calculus I", "math") : project("p2", "Untitled"),
    ...(query.get("counts") === "1"
      ? { counts: params.id === "p1" ? { chats: 1, plans: 1, outputs: 1, sources: 3 } : { chats: 0, plans: 0, outputs: 0, sources: 0 } }
      : {}),
  }),
  "GET /v1/projects/:id/plans": ({ params }: { params: Record<string, string> }) =>
    params.id === "p1"
      ? { plans: [{ id: "pl1", projectId: "p1", version: 1, status: "running", createdAt: now, updatedAt: now, counts: { total: 4, done: 1 } }] }
      : { plans: [] },
  "GET /v1/projects/:id/sources": { sources: [{ id: "s1", kind: "pdf", status: "ready", createdAt: now, updatedAt: now }] },
  "GET /v1/plans/:id": {
    plan: { id: "pl1", projectId: "p1", title: "Unit 1", version: 1, status: "running", createdAt: now, updatedAt: now },
    stages: [], edges: [], counts: { total: 4, done: 1 }, estimateUsd: 0, issues: [],
    items: [{ id: "i1", level: 1, ord: 0, type: "byte", title: "Limits, the long read", settings: {}, enabled: true, status: "done", sources: [], done: false, outputId: "o7" }],
  },
  "GET /v1/projects/:id/usage": { usage: { calls: 2, failedCalls: 0, tokensIn: 10, tokensOut: 10, usd: 0.42, unpricedCalls: 0 } },
  "GET /v1/projects/:id/outputs": ({ params }: { params: Record<string, string> }) => ({ outputs: params.id === "p1" ? [{ id: "o7", type: "byte", title: "Limits, the long read", schemaVersion: 2, createdAt: now, updatedAt: now, glimpse: { text: "A limit is where a function heads" } }] : [] }),
  "GET /v1/inbox": { sources: [{ id: "s1", kind: "web", status: "ready", createdAt: now, updatedAt: now }] },
};

/** A status line whose first word is drawn in its own element, matched by all its words. */
const statusText = (words: string) => (_: string, el: Element | null) => el?.classList.contains("making-st") === true && el.textContent === words;

test("top bar has Open Sourcebook, Projects and Library tabs and search; Inbox leaves the menu while /inbox still works; bottom links stay plain", async () => {
  renderApp("/", routes);
  const banner = screen.getByRole("banner");
  expect(within(banner).getByRole("link", { name: "Open Sourcebook home" })).toHaveAttribute("href", "/");
  const nav = within(banner).getByRole("navigation", { name: "Main" });
  expect(within(nav).getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
    ["Projects", "/"],
    ["Library", "/library"],
  ]);
  expect(within(nav).queryByText(/Inbox/)).not.toBeInTheDocument();
  expect(within(banner).getByRole("searchbox", { name: "Search projects" })).toBeInTheDocument();

  // Open on your phone and Settings are icons at the bar's right end, after search; there is no footer band.
  const phone = within(banner).getByRole("button", { name: "Open on your phone" });
  const settings = within(banner).getByRole("link", { name: "Settings" });
  expect(phone).toHaveAttribute("aria-haspopup", "dialog");
  expect(phone).toHaveAttribute("title", "Open on your phone");
  expect(settings).toHaveAttribute("href", "/settings");
  expect(settings).toHaveAttribute("title", "Settings");
  const order = [within(banner).getByRole("searchbox", { name: "Search projects" }), phone, settings];
  order.slice(1).forEach((el, i) => expect(order[i]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
  expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: "Calculus I" })).toBeInTheDocument();
  expect(screen.queryByText(/Drop a file here to start/)).not.toBeInTheDocument();
});

test("every project card has the same fixed footer (sources and things made) and no unlabelled play icons; special tags sit on the picture", async () => {
  const runningVideo = {
    plan: { id: "pl2", projectId: "p2", title: "Lesson", version: 1, status: "running", createdAt: now, updatedAt: now },
    stages: [], edges: [], counts: { total: 1, done: 0 }, estimateUsd: 0, issues: [],
    items: [{ id: "i2", level: 1, ord: 0, type: "video", title: "Intro video", settings: {}, enabled: true, status: "running", sources: [], done: false }],
  };
  const { calls } = renderApp("/", {
    ...routes,
    "GET /v1/formats": { formats: [...formats, { id: "guide", label: "guide", colorSlot: 4, icon: "book", settings: [], defaults: {}, ready: true }] },
    "GET /v1/projects": {
      projects: [
        project("p1", "Calculus I", "math"),
        project("p2", "Physics", undefined, { example: "eye-colour" }),
      ],
    },
    "GET /v1/projects/:id": ({ params, query }: { params: Record<string, string>; query: URLSearchParams }) => ({
      project: params.id === "p1" ? project("p1", "Calculus I", "math") : project("p2", "Physics", undefined, { example: "eye-colour" }),
      ...(query.get("counts") === "1"
        ? { counts: params.id === "p1" ? { chats: 1, plans: 1, outputs: 1, sources: 3 } : { chats: 0, plans: 1, outputs: 0, sources: 0 } }
        : {}),
    }),
    "GET /v1/projects/:id/plans": ({ params }: { params: Record<string, string> }) =>
      params.id === "p1"
        ? { plans: [{ id: "pl1", projectId: "p1", version: 1, status: "running", createdAt: now, updatedAt: now, counts: { total: 4, done: 1 } }] }
        : { plans: [{ id: "pl2", projectId: "p2", version: 1, status: "running", createdAt: now, updatedAt: now, counts: { total: 1, done: 0 } }] },
    "GET /v1/plans/:id": ({ params }: { params: Record<string, string> }) => (params.id === "pl1" ? routes["GET /v1/plans/:id"] : runningVideo),
  });

  const calc = (await screen.findByRole("heading", { name: "Calculus I" })).closest("a")!;
  expect(calc).toHaveAttribute("href", "/projects/p1");
  expect(calc.querySelector(".face .said")?.textContent).toBe("A limit is where a function heads");
  // The shape's tile sits at the picture's corner, named for a screen reader; the footer has no play icon.
  expect(calc.querySelector(".pface .ftile")).toHaveAttribute("title", "flashcards");
  expect(calc.querySelector(".pfoot .ftile")).toBeNull();
  const calcFoot = calc.querySelector(".pfoot")!;
  expect(calcFoot).toHaveTextContent("3 sources1 item made");
  // The sources count wears the page icon and the made count the stacked layers, as drawn.
  const paths = (svg: Element | undefined) => [...(svg?.querySelectorAll("path") ?? [])].map((e) => e.getAttribute("d"));
  const [pageIcon, layersIcon] = [...calcFoot.querySelectorAll(".pstat svg")];
  expect(paths(pageIcon)).toEqual([...ICONS.page!.matchAll(/d="([^"]+)"/g)].map((m) => m[1]));
  expect(paths(layersIcon)).toEqual([...ICONS.layers!.matchAll(/d="([^"]+)"/g)].map((m) => m[1]));
  expect(calc.textContent).not.toMatch(/\$|math|Nothing made yet/);

  const phys = (await screen.findByRole("heading", { name: "Physics" })).closest("a")!;
  const physFace = phys.querySelector(".pface")!;
  const physFoot = phys.querySelector(".pfoot")!;
  expect(within(physFace as HTMLElement).getByText("Example")).toBeInTheDocument();
  // The making line is beside the link, not inside it, so Stop is a real button; no minutes when the maker gave none.
  const card = phys.closest(".pcw") as HTMLElement;
  expect(within(card).getByText(statusText("Making video"))).toBeInTheDocument();
  expect(within(card).getByRole("button", { name: "Stop" })).toBeInTheDocument();
  expect(physFoot).toHaveTextContent("0 sources0 items made");
  expect(physFoot).not.toHaveTextContent(/Example|Making/);
  expect(calls.some((c) => c.path === "/v1/outputs")).toBe(false);
});

test("a card's picture is its project's best thing made, a video over a newer quiz; one with nothing made shows its own name over its first source's kind", async () => {
  const made = (id: string, type: string, glimpse: object) => ({ id, type, title: id, schemaVersion: 1, createdAt: now, updatedAt: now, glimpse });
  const calls: URLSearchParams[] = [];
  renderApp("/", {
    ...routes,
    "GET /v1/projects/:id/outputs": ({ params, query }: { params: Record<string, string>; query: URLSearchParams }) => {
      calls.push(query);
      return {
        outputs:
          params.id === "p1"
            ? [made("q1", "quiz", { text: "What is a limit?" }), made("v1", "video", { text: "Limits", media: { kind: "video", url: "/v1/assets/v1", atMs: 12_000 } })]
            : [],
      };
    },
  "GET /v1/projects/:id/sources": ({ params }: { params: Record<string, string> }) => ({
      sources: params.id === "p1" ? [] : [{ id: "s9", projectId: params.id, kind: "pdf", title: "Moon phases notes", status: "ready", createdAt: now, updatedAt: now }],
    }),
  });
  const calc = (await screen.findByRole("heading", { name: "Calculus I" })).closest("a")!;
  expect(calc.querySelector(".pface .still video")?.getAttribute("src")).toBe("/api/v1/assets/v1#t=12");
  expect(calc.querySelector('.pface .ftile[data-format="video"]')).not.toBeNull();
  // It looks past the newest one to find that picture.
  expect(Number(calls[0]?.get("limit"))).toBeGreaterThan(1);
  const empty = (await screen.findByRole("heading", { name: "Untitled" })).closest("a")!;
  // Nothing made and no source pictures: its own name, with the mark of its first source's kind.
  const face = empty.querySelector(".pface .empty-face")!;
  expect(face.textContent).toBe("Untitled");
  expect(face.querySelector(".mark")).not.toBeNull();
});

test("a project with nothing made shows a good picture its sources kept, passing over icons and small charts", async () => {
  const sizes: Record<string, [number, number]> = { "/api/v1/assets/icon": [16, 16], "/api/v1/assets/chart": [320, 165], "/api/v1/assets/photo": [960, 1280] };
  const RealImage = globalThis.Image;
  class SizedImage {
    naturalWidth = 0;
    naturalHeight = 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(url: string) {
      const size = sizes[url];
      setTimeout(() => {
        if (!size) return this.onerror?.();
        [this.naturalWidth, this.naturalHeight] = size;
        this.onload?.();
      });
    }
  }
  globalThis.Image = SizedImage as unknown as typeof Image;
  try {
    renderApp("/", {
      ...routes,
      "GET /v1/projects/:id/outputs": { outputs: [] },
      "GET /v1/projects/:id/pictures": ({ params }: { params: Record<string, string> }) => ({
        pictures:
          params.id === "p1"
            ? [
                { url: "/v1/assets/icon", kind: "thumbnail", sourceId: "s1" },
                { url: "/v1/assets/tiny", kind: "image", sourceId: "s1", width: 100, height: 80 },
                { url: "/v1/assets/chart", kind: "figure", sourceId: "s1" },
                { url: "/v1/assets/photo", kind: "image", sourceId: "s2" },
              ]
            : [{ url: "/v1/assets/icon", kind: "thumbnail", sourceId: "s3" }],
      }),
    });
    const calc = (await screen.findByRole("heading", { name: "Calculus I" })).closest("a")!;
    await vi.waitFor(() => expect(calc.querySelector(".empty-face img")?.getAttribute("src")).toBe("/api/v1/assets/photo"));
    const untitled = screen.getByRole("heading", { name: "Untitled" }).closest("a")!;
    await new Promise((r) => setTimeout(r, 20));
    expect(untitled.querySelector(".empty-face img")).toBeNull();
  } finally {
    globalThis.Image = RealImage;
  }
});

test("top-bar search filters projects by title and clears cleanly", async () => {
  renderApp("/", routes);
  await screen.findByRole("heading", { name: "Calculus I" });
  const search = screen.getByRole("searchbox", { name: "Search projects" });
  await userEvent.type(search, "calc");
  expect(screen.getByRole("heading", { name: "Calculus I" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Untitled" })).not.toBeInTheDocument();

  await userEvent.clear(search);
  await userEvent.type(search, "biology");
  expect(await screen.findByText("Nothing matches “biology”")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "clear the search" }));
  expect(screen.getByRole("heading", { name: "Untitled" })).toBeInTheDocument();
  expect(search).toHaveValue("");
});

test("Home is the Projects heading with New project, then the projects grid: nothing else, even when a plan has something to continue or no agent is connected", async () => {
  renderApp("/", { ...routes, "GET /v1/providers": { connector: { configured: false, reachable: false }, providers: [] } });
  await screen.findByRole("heading", { name: "Calculus I" });
  expect(screen.queryByText(/Continue/)).not.toBeInTheDocument();
  expect(screen.queryByText(/No AI is connected yet/)).not.toBeInTheDocument();
  const main = screen.getByRole("main");
  expect(main.firstElementChild).toHaveClass("home-head");
  expect(within(main.firstElementChild as HTMLElement).getByRole("heading", { level: 1, name: "Projects" })).toBeInTheDocument();
  expect(within(main.firstElementChild as HTMLElement).getByRole("button", { name: "New project" })).toBeInTheDocument();
  expect(main.children[1]).toHaveClass("grid");
});

test("a card's Stop stops the plan making it, and the line says minutes only when the maker gave a finish time", async () => {
  const soon = new Date(Date.now() + 3 * 60_000 + 20_000).toISOString();
  const running = (withJob: boolean) => ({
    plan: { id: "pl2", projectId: "p2", title: "Lesson", version: 1, status: "running", createdAt: now, updatedAt: now },
    stages: [], edges: [], counts: { total: 1, done: 0 }, estimateUsd: 0, issues: [],
    items: [{ id: "i2", level: 1, ord: 0, type: "video", title: "Intro video", settings: {}, enabled: true, status: "running", sources: [], done: false, ...(withJob ? { job: { id: "j", status: "running", stage: "w", progress: 0.4, attempt: 1, doneBy: soon } } : {}) }],
  });
  let timed = true;
  const { calls } = renderApp("/", {
    ...routes,
    "GET /v1/formats": { formats },
    "GET /v1/projects": { projects: [project("p2", "Physics")] },
    "GET /v1/projects/:id": { project: project("p2", "Physics"), counts: { chats: 0, plans: 1, outputs: 0, sources: 0 } },
    "GET /v1/projects/:id/plans": { plans: [{ id: "pl2", projectId: "p2", version: 1, status: "running", createdAt: now, updatedAt: now, counts: { total: 1, done: 0 } }] },
    "GET /v1/plans/:id": () => running(timed),
    "POST /v1/plans/:id/cancel": () => running(false),
  });
  expect(await screen.findByText(statusText("Making video · 4 min"))).toBeInTheDocument();
  timed = false;
  await userEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(calls.some((c) => c.method === "POST" && c.path === "/v1/plans/pl2/cancel")).toBe(true);
  expect(await screen.findByText(statusText("Making video"))).toBeInTheDocument();
});

test("New project sits beside the heading, not in the grid, and opens an accessible dialog that traps focus and closes on Escape", async () => {
  renderApp("/", routes);
  const grid = (await screen.findByRole("heading", { name: "Calculus I" })).closest(".grid")!;
  expect(within(grid as HTMLElement).queryByRole("button", { name: "New project" })).toBeNull();
  const plus = screen.getByRole("button", { name: "New project" });

  plus.focus();
  await userEvent.click(plus);
  const dialog = screen.getByRole("dialog", { name: "New project" });
  const nameInput = within(dialog).getByLabelText("Name");
  expect(nameInput).toHaveFocus();

  // Tab backwards from the first focusable element inside the dialog wraps to Create / last button, not outside.
  const closeBtn = within(dialog).getByRole("button", { name: "Close" });
  closeBtn.focus();
  await userEvent.tab({ shift: true });
  expect(dialog.contains(document.activeElement)).toBe(true);
  expect(document.activeElement).not.toBe(closeBtn);

  // Tab forward from the last button wraps back to the first control inside the dialog.
  const createBtn = within(dialog).getByRole("button", { name: "Create" });
  createBtn.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(closeBtn);

  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(plus).toHaveFocus();
});

const empty = { ...routes, "GET /v1/projects": { projects: [] } };

test("with no projects yet, shows New project and the example card first in the grid, with Example on its picture", async () => {
  renderApp("/", empty);
  expect(await screen.findByRole("button", { name: "New project" })).toBeInTheDocument();
  const exampleHeading = await screen.findByRole("heading", { level: 3, name: "How your eye sees colour" });
  const exampleCard = exampleHeading.closest(".pc")!;
  expect(exampleCard.closest(".grid")!.firstElementChild!.contains(exampleCard)).toBe(true);
  expect(within(exampleCard.querySelector(".pface") as HTMLElement).getByText("Example")).toBeInTheDocument();
  expect(exampleCard.querySelector(".pfoot")).toHaveTextContent("3 sources4 items made");
  expect(screen.queryByText(/Drop a file here to start/)).not.toBeInTheDocument();
  expect(screen.queryByText(/turns your notes, slides and PDFs into answers/)).not.toBeInTheDocument();
  expect(screen.queryByText("No projects yet")).not.toBeInTheDocument();
});

test("opening the example makes a project from it once, with the files kept beside it, and opens the same one after that", async () => {
  // The files beside the example's bundle are read from where the app serves them, with no download from anywhere else.
  const read: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    read.push(String(url));
    return new Response("bytes");
  });
  const { calls } = renderApp("/", {
    ...empty,
    "POST /v1/projects/import": [201, { project: { ...project("p5", "How your eye sees colour", undefined, { example: "eye-colour" }) } }],
  });
  await userEvent.click(await screen.findByRole("button", { name: "How your eye sees colour" }));
  await vi.waitFor(() => expect(calls.some((c) => c.path === "/v1/projects/import")).toBe(true));
  vi.unstubAllGlobals();
  const body = calls.find((c) => c.path === "/v1/projects/import")!.body as {
    example: string;
    bundle: { opensourcebook?: string; re?: string; files: Array<{ asset: string; name: string }> };
    files: Record<string, string>;
  };
  expect(body.example).toBe("eye-colour");
  // The example file is marked with the app's name; one written before it had that name is marked `re`.
  expect(body.bundle.opensourcebook ?? body.bundle.re).toBe("project");
  // Every file the bundle names goes in with it.
  expect(Object.keys(body.files).sort()).toEqual(body.bundle.files.map((f) => f.asset).sort());
  const examples = read.filter((url) => url.includes("/examples/eye-colour/"));
  expect(examples.map((url) => url.split("/").at(-1)!.split("?")[0]).sort()).toEqual(body.bundle.files.map((f) => f.name).sort());
  expect(Object.values(body.files)).toEqual(body.bundle.files.map(() => btoa("bytes")));
});

test("a load that fails says why and loads again on Try again", async () => {
  let tries = 0;
  renderApp("/", { ...routes, "GET /v1/projects": () => (++tries === 1 ? [500, { error: "internal", message: "The engine could not answer." }] : { projects: [project("p1", "Calculus I")] }) });
  expect(await screen.findByText("The engine could not answer.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: "Calculus I" })).toBeInTheDocument();
});

test("archived projects wait under one quiet line, and Restore brings one back", async () => {
  let archived = [project("p3", "Old course")];
  const { calls } = renderApp("/", {
    ...routes,
    "GET /v1/projects": ({ query }: { query: URLSearchParams }) => ({ projects: query.get("archived") === "only" ? archived : [project("p1", "Calculus I")] }),
    "POST /v1/projects/:id/unarchive": () => {
      archived = [];
      return { project: project("p3", "Old course") };
    },
  });
  const line = await screen.findByRole("button", { name: "Archived (1)" });
  expect(screen.queryByText("Old course")).not.toBeInTheDocument();
  await userEvent.click(line);
  expect(screen.getByRole("link", { name: "Old course" })).toHaveAttribute("href", "/projects/p3");
  await userEvent.click(screen.getByRole("button", { name: "Restore" }));
  expect(calls.some((c) => c.method === "POST" && c.path === "/v1/projects/p3/unarchive")).toBe(true);
  await vi.waitFor(() => expect(screen.queryByRole("region", { name: "Archived projects" })).not.toBeInTheDocument());
});

test("a project card's menu renames it in place, and Escape leaves it as it was", async () => {
  const { calls } = renderApp("/", { ...routes, "PATCH /v1/projects/:id": { project: project("p1", "Calculus II") } });
  await userEvent.click(await screen.findByRole("button", { name: "More for Calculus I" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  await userEvent.type(screen.getByLabelText("Project title"), " nope{Escape}");
  expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "More for Calculus I" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  const box = screen.getByLabelText("Project title");
  await userEvent.clear(box);
  await userEvent.type(box, "Calculus II{Enter}");
  expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ title: "Calculus II" });
});

test("an archived project is deleted for good only after saying what goes with it; busy is said calmly", async () => {
  let archived = [project("p3", "Old course")];
  let tries = 0;
  const { calls } = renderApp("/", {
    ...routes,
    "GET /v1/projects": ({ query }: { query: URLSearchParams }) => ({ projects: query.get("archived") === "only" ? archived : [project("p1", "Calculus I")] }),
    "GET /v1/projects/:id": ({ query }: { query: URLSearchParams }) => ({ project: project("p3", "Old course"), ...(query.get("counts") === "1" ? { counts: { chats: 1, plans: 0, outputs: 0, sources: 1 } } : {}) }),
    "DELETE /v1/projects/:id": () => {
      if (++tries === 1) return [409, { error: "project_busy", message: "A plan in this project is running; stop it first" }];
      archived = [];
      return { projectId: "p3", deleted: { chats: 1, plans: 1, outputs: 0, sources: 1 } };
    },
  });
  await userEvent.click(await screen.findByRole("button", { name: "Archived (1)" }));
  await userEvent.click(screen.getByRole("button", { name: "Delete Old course" }));
  const ask = screen.getByRole("alertdialog", { name: "Delete Old course?" });
  expect(await within(ask).findByText(/Its 1 source and 1 chat go for good\./)).toBeInTheDocument();
  // One read counts it all, as deleting would.
  expect(calls.filter((c) => c.path === "/v1/projects/p3" && c.query.get("counts") === "1")).toHaveLength(1);
  expect(calls.some((c) => c.path.startsWith("/v1/projects/p3/"))).toBe(false);
  await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);

  await userEvent.click(screen.getByRole("button", { name: "Delete Old course" }));
  const again = screen.getByRole("alertdialog");
  await within(again).findByText(/go for good/);
  await userEvent.click(within(again).getByRole("button", { name: "Delete" }));
  expect(await within(again).findByText(/still running/)).toBeInTheDocument();
  await userEvent.click(within(again).getByRole("button", { name: "Delete" }));
  expect(await screen.findByText("Deleted “Old course” with 1 source, 1 chat, and 1 plan.")).toBeInTheDocument();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});

test("a project card's menu deletes it after a plain confirmation naming what goes with it; busy is said plainly", async () => {
  let tries = 0;
  const { calls } = renderApp("/", {
    ...routes,
    "GET /v1/projects/:id": ({ query }: { query: URLSearchParams }) => ({ project: project("p1", "Calculus I"), ...(query.get("counts") === "1" ? { counts: { chats: 2, plans: 0, outputs: 5, sources: 3 } } : {}) }),
    "DELETE /v1/projects/:id": () => {
      if (++tries === 1) return [409, { error: "project_busy", message: "A plan in this project is running; stop it first" }];
      return { projectId: "p1", deleted: { chats: 2, plans: 0, outputs: 5, sources: 3 } };
    },
  });
  await userEvent.click(await screen.findByRole("button", { name: "More for Calculus I" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));
  const ask = screen.getByRole("alertdialog", { name: "Delete Calculus I?" });
  expect(await within(ask).findByText(/Its 3 sources, 5 made things, and 2 chats go for good\./)).toBeInTheDocument();
  expect(within(ask).getByText(/Archive keeps them instead/)).toBeInTheDocument();
  await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);

  await userEvent.click(screen.getByRole("button", { name: "More for Calculus I" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));
  const again = screen.getByRole("alertdialog");
  await within(again).findByText(/go for good/);
  await userEvent.click(within(again).getByRole("button", { name: "Delete" }));
  expect(await within(again).findByText(/still running/)).toBeInTheDocument();
  await userEvent.click(within(again).getByRole("button", { name: "Delete" }));
  expect(await screen.findByText("Deleted “Calculus I” with 3 sources, 5 made things, and 2 chats.")).toBeInTheDocument();
  expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(2);
});

test("a project card's menu opens with room: placed against the window, never given both a top and a bottom", async () => {
  renderApp("/", routes);
  await userEvent.click(await screen.findByRole("button", { name: "More for Calculus I" }));
  const menu = screen.getByRole("menu", { name: "More for Calculus I" });
  // jsdom draws no CSS, so the guard is on what the code sets: a box with both edges set collapses to an empty bar.
  const { top, bottom } = menu.style;
  expect(Boolean(top && top !== "auto") && Boolean(bottom && bottom !== "auto")).toBe(false);
  expect(menu.style.position).toBe("fixed");
  expect(within(menu).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Rename", "Duplicate…", "Archive" + "keeps everything", "Delete…"]);
});

test("deleting a live project can be turned into archiving from the question", async () => {
  const { calls } = renderApp("/", {
    ...routes,
    "POST /v1/projects/:id/archive": { project: { ...project("p1", "Calculus I"), archivedAt: now } },
  });
  await userEvent.click(await screen.findByRole("button", { name: "More for Calculus I" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));
  const ask = screen.getByRole("alertdialog", { name: "Delete Calculus I?" });
  expect(within(ask).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel", "Archive instead", "Delete"]);
  await within(ask).findByText(/go for good/);
  await userEvent.click(within(ask).getByRole("button", { name: "Archive instead" }));
  await vi.waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === "/v1/projects/p1/archive")).toBe(true));
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
});

describe("opening a folder", () => {
  const linked = { ...project("p3", "Course"), folder: "/Users/me/Course" };
  const withFolder = {
    ...routes,
    "GET /v1/projects": { projects: [project("p1", "Calculus I", "math"), linked] },
    "GET /v1/projects/:id": ({ params, query }: { params: Record<string, string>; query: URLSearchParams }) => ({
      project: params.id === "p3" ? linked : project("p1", "Calculus I", "math"),
      ...(query.get("counts") === "1" ? { counts: { chats: 0, plans: 0, outputs: 0, sources: params.id === "p3" ? 2 : 3 } } : {}),
    }),
    "GET /v1/projects/:id/plans": { plans: [] },
    "POST /v1/projects": (req: { body: unknown }) => [201, { project: { ...project("p9", (req.body as { title: string }).title) } }],
    "PUT /v1/projects/:id/folder": (req: { body: unknown }) => ({ project: { ...project("p9", "Notes"), folder: (req.body as { path: string }).path }, check: { folder: "/Users/me/Notes", added: ["a.md"], changed: [], missing: [], unchanged: 0, failed: [], skipped: 0, more: false } }),
  };

  beforeEach(() => {
    forgetThisComputer();
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    forgetThisComputer();
    localStorage.clear();
  });

  /** Opens New project on its Open a folder tab. */
  async function openFolderTab() {
    await userEvent.click(await screen.findByRole("button", { name: "New project" }));
    const dialog = screen.getByRole("dialog", { name: "New project" });
    const ways = await within(dialog).findByRole("group", { name: "How to start" });
    await userEvent.click(within(ways).getByRole("button", { name: "Open a folder" }));
    return dialog;
  }

  test("New project opens on Pick sources, with Open a folder second; a folder project's card shows its folder and Synced, a hand-picked one its sources", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ in: true, as: "browser" }));
    renderApp("/", withFolder);
    const grid = (await screen.findByRole("heading", { name: "Calculus I" })).closest(".grid")! as HTMLElement;
    expect(within(grid).getAllByRole("button").filter((b) => !b.closest(".pcw"))).toEqual([]);
    const course = screen.getByRole("heading", { name: "Course" }).closest(".pc")! as HTMLElement;
    // The folder's name, not its whole path, which shows on hover.
    expect(within(course).getByTitle("/Users/me/Course")).toHaveTextContent(/^Course/);
    expect(within(course).queryByText("/Users/me/Course")).toBeNull();
    expect(within(course).getByText("Synced")).toBeInTheDocument();
    expect(within(course).queryByText(/sources?$/)).toBeNull();
    const calculus = screen.getByRole("heading", { name: "Calculus I" }).closest(".pc")! as HTMLElement;
    expect(within(calculus).getByTitle("3 sources")).toBeInTheDocument();
    expect(within(calculus).queryByText("Synced")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "New project" }));
    const dialog = screen.getByRole("dialog", { name: "New project" });
    const ways = await within(dialog).findByRole("group", { name: "How to start" });
    expect(within(ways).getAllByRole("button").map((b) => b.textContent)).toEqual(["Pick sources", "Open a folder"]);
    expect(within(ways).getByRole("button", { name: "Pick sources" })).toHaveAttribute("aria-pressed", "true");

    // Pick sources has the usual adder, without its own Choose a folder, and a way to Open a folder.
    expect(within(dialog).getByRole("button", { name: "Choose files" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Choose a folder" })).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "Open it as a folder" }));
    expect(within(ways).getByRole("button", { name: "Open a folder" })).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByRole("switch", { name: "Keep in sync" })).toHaveAttribute("aria-checked", "true");
    expect(within(dialog).getByRole("button", { name: "Open folder" })).toBeDisabled();
  });

  test("New project opens on the way picked last, and remembers a switch back too", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ in: true, as: "browser" }));
    renderApp("/", withFolder);
    let dialog = await openFolderTab();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await userEvent.click(screen.getByRole("button", { name: "New project" }));
    dialog = screen.getByRole("dialog", { name: "New project" });
    let ways = await within(dialog).findByRole("group", { name: "How to start" });
    expect(within(ways).getByRole("button", { name: "Open a folder" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(ways).getByRole("button", { name: "Pick sources" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await userEvent.click(screen.getByRole("button", { name: "New project" }));
    dialog = screen.getByRole("dialog", { name: "New project" });
    ways = await within(dialog).findByRole("group", { name: "How to start" });
    expect(within(ways).getByRole("button", { name: "Pick sources" })).toHaveAttribute("aria-pressed", "true");
  });

  test("New project's path box is not a nested form; Enter and Use pick the folder without submitting the dialog", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ in: true, as: "browser" }));
    renderApp("/", withFolder);
    let dialog = await openFolderTab();
    const input = await within(dialog).findByRole("textbox", { name: "Folder to open" });
    const pathBox = input.closest(".folderfield");
    expect(pathBox?.tagName).toBe("SPAN");
    expect(pathBox?.closest("form")?.classList.contains("np-form")).toBe(true);
    expect(pathBox?.querySelector("form")).toBeNull();
    expect(dialog.querySelectorAll("form form")).toHaveLength(0);

    await userEvent.type(input, "/Users/me/EnterNotes{Enter}");
    expect(within(dialog).getByLabelText("Name")).toHaveValue("EnterNotes");
    expect(dialog).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    dialog = await openFolderTab();
    await userEvent.type(await within(dialog).findByRole("textbox", { name: "Folder to open" }), "/Users/me/UseNotes/");
    await userEvent.click(within(dialog).getByRole("button", { name: "Use" }));
    expect(within(dialog).getByLabelText("Name")).toHaveValue("UseNotes");
    expect(dialog).toBeInTheDocument();
  });

  test("a typed folder names the project and links it, kept in sync; a folder linked already opens its project", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ in: true, as: "browser" }));
    const { calls } = renderApp("/", withFolder);
    const dialog = await openFolderTab();
    await userEvent.type(await within(dialog).findByRole("textbox", { name: "Folder to open" }), "/Users/me/Notes/");
    await userEvent.click(within(dialog).getByRole("button", { name: "Use" }));
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Notes");
    await userEvent.click(within(dialog).getByRole("button", { name: "Open folder" }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === "PUT" && c.path === "/v1/projects/p9/folder")).toBe(true));
    expect(calls.find((c) => c.method === "POST" && c.path === "/v1/projects")!.body).toEqual({ title: "Notes" });
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ path: "/Users/me/Notes/" });
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  test("with Keep in sync off, the folder is read once: linked, then unlinked, its sources kept", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ in: true, as: "browser" }));
    const { calls } = renderApp("/", { ...withFolder, "DELETE /v1/projects/:id/folder": { project: project("p9", "Slides") } });
    const dialog = await openFolderTab();
    await userEvent.type(await within(dialog).findByRole("textbox", { name: "Folder to open" }), "/Users/me/Slides");
    await userEvent.click(within(dialog).getByRole("button", { name: "Use" }));
    await userEvent.click(within(dialog).getByRole("switch", { name: "Keep in sync" }));
    expect(within(dialog).getByText(/read once now/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Open folder" }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.path === "/v1/projects/p9/folder")).toBe(true));
    const order = calls.filter((c) => c.path === "/v1/projects/p9/folder").map((c) => c.method);
    expect(order).toEqual(["PUT", "DELETE"]);
  });

  test("a folder some project is linked to already opens that project, making nothing", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ in: true, as: "browser" }));
    const { calls } = renderApp("/", withFolder);
    const dialog = await openFolderTab();
    await userEvent.type(await within(dialog).findByRole("textbox", { name: "Folder to open" }), "/Users/me/Course/");
    await userEvent.click(within(dialog).getByRole("button", { name: "Use" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Open folder" }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === "GET" && c.path === "/v1/projects/p3")).toBe(true));
    expect(calls.some((c) => c.method === "POST" && c.path === "/v1/projects")).toBe(false);
  });

  test("on a paired phone New project has no Open a folder, even when it was picked last: only the sources, with their own Choose a folder", async () => {
    localStorage.setItem("opensourcebook.newProjectWay", "folder");
    vi.stubGlobal("fetch", async () => Response.json({ in: true, as: "device" }));
    renderApp("/", withFolder);
    await screen.findByRole("heading", { name: "Calculus I" });
    await new Promise((done) => setTimeout(done, 20));
    await userEvent.click(screen.getByRole("button", { name: "New project" }));
    const dialog = screen.getByRole("dialog", { name: "New project" });
    await new Promise((done) => setTimeout(done, 20));
    expect(within(dialog).queryByRole("group", { name: "How to start" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Open a folder" })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Choose a folder" })).toBeInTheDocument();
  });
});
