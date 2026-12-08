/**
 * Projects, their sources and the Inbox (docs/api.md, "Projects" and
 * "Sources in a project and the Inbox").
 *
 *   POST  /v1/projects                  → 201 { project }
 *   GET   /v1/projects                  → 200 { projects, nextCursor? }   ?archived=include|only, paged
 *   GET   /v1/projects/:id              → 200 { project, counts? }        ?counts=1 adds { chats, plans, outputs, sources }
 *   PATCH /v1/projects/:id              → 200 { project }
 *   POST  /v1/projects/:id/archive      → 200 { project }
 *   POST  /v1/projects/:id/unarchive    → 200 { project }
 *   DELETE /v1/projects/:id             → 200 { projectId, deleted: { chats, plans, outputs, sources } }
 *   POST  /v1/projects/:id/duplicate    → 201 { project, copied: { sources, chats } }   { chats?: boolean } (studio/duplicate.ts)
 *   GET   /v1/projects/:id/sources      → 200 { sources, nextCursor? }    paged, oldest first
 *   GET   /v1/projects/:id/pictures     → 200 { pictures }                 the pictures its sources kept, previews first
 *   GET   /v1/inbox                     → 200 { sources, nextCursor? }    paged, newest first
 *   POST  /v1/sources/:id/file          → 200 { source }                   { projectId: string | null }
 *   GET   /v1/projects/:id/export       → 200 { bundle }                   the project as one file (studio/bundle.ts)
 *   POST  /v1/projects/import           → 201 { project, droppedCites, droppedOutputs }   { bundle, example?, files? }
 *
 * Another owner's project or source is a 404, like one that does not exist.
 */
import { authenticate, errorResponse, json, notFound, pageBody, pageParams, readJsonObject } from "../http";
import type { ArchivedFilter, ListedSource, Project, ProjectPatch } from "../studio/repositories";
import { STALE_TURN_MS } from "../chat/service";
import { deleteProject as deleteProjectAndContents, projectContents } from "../studio/removal";
import { AssetStore } from "../assets";
import { sha256Hex } from "../net";
import { SOURCE_KINDS, type SourceKind } from "../types/source";
import { BundleError, bundleFiles, bundleSourceFiles, exportProject, importProject, type StoredFiles } from "../studio/bundle";
import { duplicateProject as copyProject } from "../studio/duplicate";
import type { EngineDeps } from "../wiring";
import { linksChanged } from "./folders";
import { listedSourceView } from "./sources";
import { FieldError, clearableId, clearableInteger, clearableText, object, readFields, required, text } from "./fields";

const MAX_TITLE = 200;
const MAX_LABEL = 100;
const MAX_SETTINGS_CHARS = 16_000;
const MAX_COLOR = 0xffffff;

export async function createProject(request: Request, deps: EngineDeps): Promise<Response> {
  const auth = await authenticate(request, deps.clientToken);
  if ("response" in auth) return auth.response;
  const read = await readJsonObject(request);
  if ("response" in read) return read.response;
  const fields = readFields(() => {
    const patch = projectFields(read.body);
    return { ...patch, title: required(patch.title, "title") };
  });
  if ("response" in fields) return fields.response;
  const { title, icon, colorHex, category, settings } = fields.value;
  const project = await deps.repos.projects.create({
    ownerId: auth.ownerId,
    title,
    ...(icon ? { icon } : {}),
    ...(typeof colorHex === "number" ? { colorHex } : {}),
    ...(category ? { category } : {}),
    ...(settings ? { settings } : {}),
  });
  return json({ project: projectView(project) }, 201);
}

export async function listProjects(request: Request, deps: EngineDeps): Promise<Response> {
  const auth = await authenticate(request, deps.clientToken);
  if ("response" in auth) return auth.response;
  const url = new URL(request.url);
  const paging = pageParams(url);
  if ("response" in paging) return paging.response;
  const archived = url.searchParams.get("archived");
  if (archived !== null && archived !== "include" && archived !== "only") {
    return errorResponse("invalid_request", "archived must be include or only", 400);
  }
  const page = await deps.repos.projects.page(auth.ownerId, paging, (archived ?? "exclude") as ArchivedFilter);
  return json(pageBody("projects", page, projectView));
}

export async function getProject(request: Request, id: string, deps: EngineDeps): Promise<Response> {
  const owned = await ownedProject(request, id, deps);
  if ("response" in owned) return owned.response;
  // What deleting it would take, counted the way DELETE reports it.
  const counts = new URL(request.url).searchParams.get("counts") === "1" ? await projectContents(deps.repos, id) : undefined;
  return json({ project: projectView(owned.project), ...(counts ? { counts } : {}) });
}

export async function updateProject(request: Request, id: string, deps: EngineDeps): Promise<Response> {
  const owned = await ownedProject(request, id, deps);
  if ("response" in owned) return owned.response;
  const read = await readJsonObject(request);
  if ("response" in read) return read.response;
  const fields = readFields(() => projectFields(read.body));
  if ("response" in fields) return fields.response;
  const project = await deps.repos.projects.update(id, fields.value);
  return json({ project: projectView(project!) });
}

/**
 * A new project with the same sources, named "<title> (copy)" (`POST /v1/projects/:id/duplicate`; studio/duplicate.ts).
 * `{ chats: true }` copies its chats too; without it, or with an empty body, the copy has none.
 */
export async function duplicateProject(request: Request, id: string, deps: EngineDeps): Promise<Response> {
  const owned = await ownedProject(request, id, deps);
  if ("response" in owned) return owned.response;
  let chats = false;
  if ((await request.clone().text()).trim()) {
    const read = await readJsonObject(request);
    if ("response" in read) return read.response;
    if (read.body.chats !== undefined && typeof read.body.chats !== "boolean") return errorResponse("invalid_request", "chats must be true or false", 400);
    chats = read.body.chats === true;
  }
  const copied = await copyProject({ repos: deps.repos, ...(deps.bucket ? { bucket: deps.bucket } : {}) }, id, { chats });
  const project = await deps.repos.projects.get(copied.projectId);
  return json({ project: projectView(project!), copied: { sources: copied.sources, chats: copied.chats } }, 201);
}

export async function archiveProject(request: Request, id: string, archive: boolean, deps: EngineDeps): Promise<Response> {
  const owned = await ownedProject(request, id, deps);
  if ("response" in owned) return owned.response;
  const project = archive ? await deps.repos.projects.archive(id) : await deps.repos.projects.unarchive(id);
  // An archived project's folder is not watched; brought back, it is again.
  if (project?.folder) await linksChanged(deps);
  return json({ project: projectView(project!) });
}

/**
 * Deletes a project for good with everything in it (`DELETE /v1/projects/:id`;
 * studio/removal.ts). Refused while one of its plans is running or a reply
 * is being written in one of its chats.
 */
export async function deleteProject(request: Request, id: string, deps: EngineDeps): Promise<Response> {
  const owned = await ownedProject(request, id, deps);
  if ("response" in owned) return owned.response;
  const plans = await deps.repos.plans.listByProject(id);
  if (plans.some((plan) => plan.status === "running")) {
    return errorResponse("project_busy", "A plan in this project is running; stop it first", 409);
  }
  const chats = await deps.repos.sessions.listByProject(id);
  if (chats.some((chat) => chat.busySince && Date.now() - Date.parse(chat.busySince) < STALE_TURN_MS)) {
    return errorResponse("project_busy", "A reply is being written in this project; wait for it", 409);
  }
  const deleted = await deleteProjectAndContents(deps, owned.project);
  if (owned.project.folder) await linksChanged(deps);
  return json({ projectId: id, deleted });
}

export async function listProjectSources(request: Request, id: string, deps: EngineDeps): Promise<Response> {
  const owned = await ownedProject(request, id, deps);
  if ("response" in owned) return owned.response;
  const paging = pageParams(new URL(request.url));
  if ("response" in paging) return paging.response;
  return json(pageBody("sources", await deps.repos.sources.pageByProject(id, paging), sourceView));
}

/** How many of a project's sources, and how many pictures from them, a list of its pictures looks at and gives. */
const PICTURE_SOURCES = 50;
const MAX_PICTURES = 12;

/** A picture a project's source kept, as a list of its pictures gives it. */
export interface ProjectPicture {
  url: string;
  kind: string;
  sourceId: string;
  width?: number;
  height?: number;
  caption?: string;
}

/**
 * The pictures a project's sources kept when they were read, for a client to choose one to show for the project:
 * each page's own preview picture first, then the rest in the order the sources were added, each once. Sound and
 * video files are left out; a source not read yet gives none.
 */
export async function listProjectPictures(request: Request, id: string, deps: EngineDeps): Promise<Response> {
  const owned = await ownedProject(request, id, deps);
  if ("response" in owned) return owned.response;
  const sources = (await deps.repos.sources.pageByProject(id, { limit: PICTURE_SOURCES })).rows;
  const previews: ProjectPicture[] = [];
  const rest: ProjectPicture[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    const extraction = await deps.repos.sources.getExtraction(source.contentHash);
    if (extraction?.status !== "ready") continue;
    for (const asset of extraction.envelope?.assets ?? []) {
      if (asset.kind === "audio" || asset.kind === "video" || !asset.url || seen.has(asset.url)) continue;
      seen.add(asset.url);
      const picture: ProjectPicture = {
        url: asset.url,
        kind: asset.kind,
        sourceId: source.id,
        ...(asset.width ? { width: asset.width } : {}),
        ...(asset.height ? { height: asset.height } : {}),
        ...(asset.caption ? { caption: asset.caption } : {}),
      };
      (asset.kind === "thumbnail" ? previews : rest).push(picture);
    }
  }
  return json({ pictures: [...previews, ...rest].slice(0, MAX_PICTURES) });
}

export async function listInbox(request: Request, deps: EngineDeps): Promise<Response> {
  const auth = await authenticate(request, deps.clientToken);
  if ("response" in auth) return auth.response;
  const paging = pageParams(new URL(request.url));
  if ("response" in paging) return paging.response;
  return json(pageBody("sources", await deps.repos.sources.pageInbox(auth.ownerId, paging), sourceView));
}

export async function fileSource(request: Request, id: string, deps: EngineDeps): Promise<Response> {
  const auth = await authenticate(request, deps.clientToken);
  if ("response" in auth) return auth.response;
  const read = await readJsonObject(request);
  if ("response" in read) return read.response;
  const source = await deps.repos.sources.get(id);
  if (!source || source.ownerId !== auth.ownerId || source.removedAt) return notFound("Source not found");
  const fields = readFields(() => {
    if (!("projectId" in read.body)) throw new FieldError("projectId is required; null files it back to the Inbox");
    return clearableId(read.body, "projectId")!;
  });
  if ("response" in fields) return fields.response;
  const projectId = fields.value;
  if (projectId !== null) {
    const project = await deps.repos.projects.get(projectId);
    if (!project || project.ownerId !== auth.ownerId) return errorResponse("project_not_found", "Project not found", 404);
    if (project.archivedAt) return errorResponse("project_archived", "An archived project takes no new sources", 409);
  }
  const moved = source.projectId === (projectId ?? undefined) ? source : (await deps.repos.sources.moveToProject(id, projectId))!;
  return json({ source: await listedSourceView(deps, moved) });
}

/** The caller's project, or the response to send. */
export async function ownedProject(request: Request, id: string, deps: EngineDeps): Promise<{ project: Project; ownerId: string } | { response: Response }> {
  const auth = await authenticate(request, deps.clientToken);
  if ("response" in auth) return auth;
  const project = await deps.repos.projects.get(id);
  if (!project || project.ownerId !== auth.ownerId) return { response: notFound("Project not found") };
  return { project, ownerId: auth.ownerId };
}

function projectFields(body: Record<string, unknown>): ProjectPatch {
  const patch: ProjectPatch = {};
  const title = text(body, "title", MAX_TITLE);
  if (title !== undefined) patch.title = title;
  const icon = clearableText(body, "icon", MAX_LABEL);
  if (icon !== undefined) patch.icon = icon;
  const colorHex = clearableInteger(body, "colorHex", 0, MAX_COLOR);
  if (colorHex !== undefined) patch.colorHex = colorHex;
  const category = clearableText(body, "category", MAX_LABEL);
  if (category !== undefined) patch.category = category;
  const settings = object(body, "settings", MAX_SETTINGS_CHARS);
  if (settings !== undefined) patch.settings = settings;
  return patch;
}

/** A project as clients see it: no owner hash. */
export function projectView(project: Project): Omit<Project, "ownerId"> {
  const { ownerId: _owner, ...view } = project;
  return view;
}

function sourceView(source: ListedSource): Omit<ListedSource, "ownerId" | "contentHash"> {
  const { ownerId: _owner, contentHash: _hash, ...view } = source;
  return view;
}

/**
 * `GET /v1/projects/:id/export` → 200 { bundle }: the project as one file
 * (studio/bundle.ts): its sources' text, its chats and its plans with what
 * they made.
 */
export async function exportProjectBundle(request: Request, id: string, deps: EngineDeps): Promise<Response> {
  const owned = await ownedProject(request, id, deps);
  if ("response" in owned) return owned.response;
  return json({ bundle: await exportProject(deps.repos, id, storedFiles(deps)) });
}

/**
 * `POST /v1/projects/import` { bundle, example?, files? } → 201 { project, droppedCites, droppedOutputs }:
 * a new project from a bundle, every cite checked again against the text
 * it brings. `example` names the example folder it came from, kept in the
 * project's settings so a client can find the copy it already opened.
 * `files` hands in the files the bundle names, by id, each as base64; a
 * file's bytes must hash to its id. Only files the bundle names are kept.
 */
export async function importProjectBundle(request: Request, deps: EngineDeps): Promise<Response> {
  const auth = await authenticate(request, deps.clientToken);
  if ("response" in auth) return auth.response;
  const read = await readJsonObject(request);
  if ("response" in read) return read.response;
  const example = read.body.example;
  if (example !== undefined && (typeof example !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(example))) {
    return errorResponse("invalid_request", "example must be a folder name: lower-case letters, digits and dashes", 400);
  }
  const files = read.body.files;
  if (files !== undefined && !(typeof files === "object" && files !== null && !Array.isArray(files) && Object.values(files).every((f) => typeof f === "string"))) {
    return errorResponse("invalid_request", "files must name each file by its id, its bytes as base64", 400);
  }
  try {
    const handed = files ? await keepBundleFiles(read.body.bundle, files as Record<string, string>, deps) : new Map<string, Uint8Array>();
    const imported = await importProject(deps.repos, {
      ownerId: auth.ownerId,
      bundle: read.body.bundle,
      stored: storedFiles(deps),
      ...(example ? { settings: { example } } : {}),
      addText: async ({ projectId, text, title, kind, url, file }) => {
        const known = (SOURCE_KINDS as readonly string[]).includes(kind ?? "") ? (kind as SourceKind) : undefined;
        const added = await deps.sources.add({ ownerId: auth.ownerId, projectId, text, ...(title ? { title } : {}), ...(known ? { kind: known } : {}) });
        // Where its text was read from: its link, and its own file when the bundle brought it.
        const bytes = file ? handed.get(file.asset) : undefined;
        const upload = bytes && file ? await deps.uploads.putUpload(bytes, file.contentType, file.name) : undefined;
        const link = url && /^https?:\/\//.test(url) ? url : undefined;
        if (link || upload) await deps.repos.sources.setReadFrom(added.source.id, { ...(link ? { url: link } : {}), ...(upload ? { uploadId: upload.id, fileName: file!.name } : {}) });
        return { id: added.source.id, contentHash: added.source.contentHash };
      },
    });
    const project = (await deps.repos.projects.get(imported.projectId))!;
    return json({ project: projectView(project), droppedCites: imported.droppedCites, droppedOutputs: imported.droppedOutputs }, 201);
  } catch (error) {
    if (error instanceof BundleError) return errorResponse("invalid_bundle", error.message, 400);
    throw error;
  }
}

/** The engine's kept files as a bundle sees them (studio/bundle.ts). */
function storedFiles(deps: EngineDeps): StoredFiles {
  const assets = new AssetStore(deps.bucket);
  return {
    contentType: async (asset) => (await assets.headAsset(asset))?.contentType,
    upload: async (id) => {
      const upload = await deps.uploads.getUpload(id);
      return upload ? { bytes: upload.bytes, contentType: upload.contentType } : undefined;
    },
  };
}

/**
 * The files handed in with a bundle, each one the bundle names and whose bytes hash to its id, by id. The ones its
 * made things show are kept at once; a source's own file is kept as that source's upload when the source is added.
 */
async function keepBundleFiles(bundle: unknown, files: Record<string, string>, deps: EngineDeps): Promise<Map<string, Uint8Array>> {
  const assets = new AssetStore(deps.bucket);
  const handed = new Map<string, Uint8Array>();
  const sourceFiles = new Set(bundleSourceFiles(bundle));
  for (const named of bundleFiles(bundle)) {
    const base64 = files[named.asset];
    if (base64 === undefined) continue;
    const bytes = fromBase64(base64);
    if (!bytes || (await sha256Hex(bytes.buffer as ArrayBuffer)) !== named.asset) throw new BundleError(`The file ${named.name} is not the file the bundle names`);
    handed.set(named.asset, bytes);
    if (sourceFiles.has(named.asset)) continue;
    const type = named.contentType.split("/")[0];
    await assets.putAsset(bytes, { kind: type === "video" || type === "audio" ? type : type === "image" ? "image" : "file", contentType: named.contentType });
  }
  return handed;
}

function fromBase64(value: string): Uint8Array | undefined {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return undefined;
  }
}
