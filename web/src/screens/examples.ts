import type { ApiClient } from "../api/client";
import type { Project } from "../api/types";

/**
 * The finished example projects kept in the repo's `examples/` folder
 * (docs/STRUCTURE.md): each folder holds `project.json`, a project bundle
 * the engine wrote out (`GET /v1/projects/:id/export`), and beside it the
 * files its bundle names (a video, an audio, a PDF), handed in with it when
 * it is opened so they play with no download. Nothing here names one: the
 * list is whatever folders are there, in folder-name order.
 */
export interface Example {
  /** The folder's name. */
  name: string;
  load: () => Promise<ExampleBundle>;
}

/** The part of a project bundle the app reads to describe an example; the engine reads the rest. */
export interface ExampleBundle {
  /** What marks the file as a project: written as `opensourcebook`, and as `re` by a copy from before the app had its name. */
  opensourcebook?: "project";
  re?: "project";
  version: number;
  project: { title: string };
  sources: Array<{ key: string; title?: string }>;
  chats: Array<{ key: string; title?: string; messages: Array<{ role: string }> }>;
  plans?: Array<{ items: Array<{ type: string; title: string; output?: unknown }> }>;
  /** The files kept beside the bundle, by the name each has in the folder. */
  files?: Array<{ asset: string; name: string; contentType: string }>;
}

const bundles = import.meta.glob<ExampleBundle>("../../../examples/*/project.json", { import: "default" });
/** Every other file in an example's folder, as the address the app serves it at. */
const kept = import.meta.glob<string>(["../../../examples/*/*", "!../../../examples/*/*.json", "!../../../examples/*/*.md"], { query: "?url", import: "default" });

export const EXAMPLES: Example[] = Object.entries(bundles)
  .map(([path, load]) => ({ name: path.split("/").at(-2)!, load }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** What an example holds, counted for a line under its title. */
export function exampleCounts(bundle: ExampleBundle): { sources: number; answers: number; made: Array<{ type: string; title: string }> } {
  return {
    sources: bundle.sources.length,
    answers: bundle.chats.reduce((n, chat) => n + chat.messages.filter((m) => m.role === "assistant").length, 0),
    made: (bundle.plans ?? []).flatMap((plan) => plan.items.filter((item) => item.output !== undefined).map(({ type, title }) => ({ type, title }))),
  };
}

/**
 * Opens an example as a project of the person's own: the copy opened
 * before when there is one (archived or not), else a new one made from the
 * bundle. Answers the project.
 */
export async function openExample(client: ApiClient, example: Example): Promise<Project> {
  const projects = await client.all((q) => client.listProjects({ ...q, archived: "include" }));
  const opened = projects.find((p) => p.settings.example === example.name);
  if (opened) {
    if (opened.archivedAt) return client.unarchiveProject(opened.id);
    return opened;
  }
  const bundle = await example.load();
  return client.importProject(bundle, example.name, await exampleFiles(example.name, bundle));
}

/** The files an example's bundle names, read from its folder, each as base64 by its id. */
async function exampleFiles(name: string, bundle: ExampleBundle): Promise<Record<string, string> | undefined> {
  if (!bundle.files?.length) return undefined;
  const files: Record<string, string> = {};
  for (const file of bundle.files) {
    const url = kept[`../../../examples/${name}/${file.name}`];
    if (!url) continue;
    // A file that cannot be read is left out: the engine opens the example without the made thing that uses it.
    const response = await fetch(await url()).catch(() => undefined);
    if (!response?.ok) continue;
    files[file.asset] = base64Of(await response.arrayBuffer());
  }
  return files;
}

function base64Of(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  for (let at = 0; at < view.length; at += 0x8000) binary += String.fromCharCode(...view.subarray(at, at + 0x8000));
  return btoa(binary);
}
