/**
 * A copy of a project (engine/docs/api.md, "Duplicating a project"): a new project named "<title> (copy)" with the
 * same sources, each its own row and, for an uploaded file, its own copy of the file, so changing or deleting either
 * project leaves the other as it was. What was read from a source is kept once by its content and shared, as it is
 * for the same file added twice. With `chats`, its chats come too, with their messages and what the agent did in
 * them; otherwise the copy starts with none. Plans and what was made stay with the original: in the copied chats every
 * id of the original's that was not copied (a plan, an item, a thing made) reads `COPIED_ELSEWHERE`, and the cards
 * that pointed at one are marked `copied`, a plain record of what happened there that acts on nothing.
 */
import { uploadKeyForId } from "../uploads";
import type { R2BucketLike } from "../types";
import type { StudioRepositories } from "./repositories";
import { OWN_ID_TABLES, type Row } from "./repositories/project-rows";

export interface DuplicateDeps {
  repos: StudioRepositories;
  bucket?: R2BucketLike;
  now?: () => string;
  newId?: () => string;
}

export interface Duplicated {
  projectId: string;
  title: string;
  sources: number;
  chats: number;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const CHAT_TABLES = ["sessions", "messages", "agent_turns", "agent_steps"] as const;
/** What a copied chat says in place of an id of the original's that stayed there. Not an id, so nothing can act on it. */
export const COPIED_ELSEWHERE = "copied-from-another-project";

/** A copied reply's plan and make cards that pointed at what stayed with the original: records only, nothing to act on. */
function markCopiedCards(content: string | number | null): string | number | null {
  if (typeof content !== "string" || !content.includes(COPIED_ELSEWHERE)) return content;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return content;
  }
  const pieces = (parsed as { pieces?: unknown })?.pieces;
  if (!Array.isArray(pieces)) return content;
  const elsewhere = (value: unknown) => typeof value === "string" && value === COPIED_ELSEWHERE;
  (parsed as { pieces: unknown[] }).pieces = pieces.map((piece) => {
    if (!piece || typeof piece !== "object") return piece;
    const p = piece as Record<string, unknown>;
    const remakes = p.remakes as { planId?: unknown } | undefined;
    if (!elsewhere(p.planId) && !elsewhere(remakes?.planId)) return piece;
    const { remakes: _left, ...rest } = p;
    return { ...rest, copied: true };
  });
  return JSON.stringify(parsed);
}

/** Copies the project; the caller checked the owner. */
export async function duplicateProject(deps: DuplicateDeps, projectId: string, options: { chats: boolean }): Promise<Duplicated> {
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const now = deps.now?.() ?? new Date().toISOString();
  const tables = await deps.repos.projectRows.rowsOf(projectId);
  const original = tables.projects?.[0];
  if (!original) throw new Error(`No project ${projectId}`);
  // A source the person removed stays only while a reply cites it: copied with the chats, else left behind.
  const sources = (tables.sources ?? []).filter((row) => options.chats || row.removed_at === null || row.removed_at === undefined);
  const chats = options.chats ? Object.fromEntries(CHAT_TABLES.map((table) => [table, tables[table] ?? []])) : {};

  const map = new Map<string, string>();
  map.set(projectId.toLowerCase(), newId());
  for (const row of [...sources, ...Object.values(chats).flat()]) map.set(String(row.id).toLowerCase(), newId());
  // Each uploaded file gets its own copy, so deleting one project never takes the other's file.
  const uploads = [...new Set(sources.flatMap((row) => (typeof row.upload_id === "string" && row.upload_id ? [row.upload_id] : [])))];
  if (deps.bucket) {
    for (const upload of uploads) {
      const object = await deps.bucket.get(uploadKeyForId(upload));
      if (!object) continue;
      const copy = newId();
      await deps.bucket.put(uploadKeyForId(copy), await object.arrayBuffer(), {
        ...(object.httpMetadata?.contentType ? { httpMetadata: { contentType: object.httpMetadata.contentType } } : {}),
        ...(object.customMetadata ? { customMetadata: object.customMetadata } : {}),
      });
      map.set(upload.toLowerCase(), copy);
    }
  }
  // Every id of the original's own that is not copied (its plans, their items, what was made): what a copied chat must
  // not point at. Read text (chunks) is shared by content, not the project's, so a cite of it stays as it is.
  const leftBehind = new Set(
    OWN_ID_TABLES.flatMap((table) => tables[table] ?? [])
      .flatMap((row) => (typeof row.id === "string" && !map.has(row.id.toLowerCase()) ? [row.id.toLowerCase()] : [])),
  );
  const remap = (value: string | number | null): string | number | null =>
    typeof value === "string" ? value.replace(UUID, (id) => map.get(id.toLowerCase()) ?? (leftBehind.has(id.toLowerCase()) ? COPIED_ELSEWHERE : id)) : value;
  const copied = (rows: Row[]): Row[] => rows.map((row) => Object.fromEntries(Object.entries(row).map(([column, value]) => [column, remap(value)])));

  const project: Row = {
    ...copied([original])[0]!,
    title: `${String(original.title)} (copy)`.slice(0, 200),
    created_at: now,
    updated_at: now,
    archived_at: null,
    // The copy is its own project: not linked to the original's folder, and its own folder in the library.
    folder_path: null,
    folder_checked_at: null,
    library_name: null,
  };
  const sessions = copied(chats.sessions ?? []).map((row) => ({ ...row, busy_since: null }));
  const turns = copied(chats.agent_turns ?? []).map((row) => (row.state === "running" ? { ...row, state: "stopped" } : row));
  await deps.repos.projectRows.insert([
    { table: "projects", rows: [project] },
    { table: "sources", rows: copied(sources) },
    { table: "sessions", rows: sessions },
    { table: "messages", rows: copied(chats.messages ?? []).map((row) => ({ ...row, content_json: markCopiedCards(row.content_json ?? null) })) },
    { table: "agent_turns", rows: turns },
    { table: "agent_steps", rows: copied(chats.agent_steps ?? []) },
  ]);
  return {
    projectId: String(project.id),
    title: String(project.title),
    sources: sources.filter((row) => row.removed_at === null || row.removed_at === undefined).length,
    chats: sessions.length,
  };
}
