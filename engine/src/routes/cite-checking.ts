/**
 * Whether every reply's cites are checked for support once the reply is done (docs/api.md, "Checking that quotes
 * support their sentences"). Off by default: the check is a turn of the person's own agent. Settings is its switch.
 *
 *   GET /v1/cite-checking   → 200 { everyAnswer: boolean }
 *   PUT /v1/cite-checking   { everyAnswer: boolean } → 200 { everyAnswer: boolean }
 *
 * Kept per owner (`owner_settings`, `chat.check-cites`).
 */
import { CHECK_EVERY_ANSWER_KEY, checksEveryAnswer } from "../chat/cite-support";
import { authenticate, errorResponse, json, readJsonObject } from "../http";
import type { EngineDeps } from "../wiring";

export async function getCiteChecking(request: Request, deps: EngineDeps): Promise<Response> {
  const auth = await authenticate(request, deps.clientToken);
  if ("response" in auth) return auth.response;
  return json({ everyAnswer: await checksEveryAnswer(deps.repos, auth.ownerId) });
}

export async function putCiteChecking(request: Request, deps: EngineDeps): Promise<Response> {
  const auth = await authenticate(request, deps.clientToken);
  if ("response" in auth) return auth.response;
  const read = await readJsonObject(request);
  if ("response" in read) return read.response;
  const { everyAnswer } = read.body;
  if (typeof everyAnswer !== "boolean") return errorResponse("invalid_request", "Send everyAnswer: true or false", 400);
  await deps.repos.ownerSettings.set(auth.ownerId, CHECK_EVERY_ANSWER_KEY, everyAnswer ? true : null);
  return json({ everyAnswer });
}
