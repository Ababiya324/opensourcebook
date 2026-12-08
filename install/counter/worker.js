// The counter at api.opensourcebook.app: the newest version for the app's update check, and plain counts of how
// the app is used, for those who turn usage counts on. It never reads, logs or stores the address a request comes
// from, and keeps no text beyond the short fields listed in USAGE_FIELDS: an agent, model, style or error code that is
// not on its fixed list is stored as "other", and daily caps keep its storage from being grown on purpose (LIMITS).
//
//   GET  /v1/latest?v=<version>&os=<mac|windows|linux>   the newest release, in GitHub's own shape; counts (day, version, os)
//   POST /v1/usage                                       one made or failed video; counts it by day and its fields
//
// The handlers take their storage and fetch as arguments, so the tests run them in Node without Cloudflare.

export const REPO = "Mikiyas-Meles-Assefa/opensourcebook";
export const OSES = ["mac", "windows", "linux"];
export const EVENTS = ["video_made", "video_failed"];
export const MAX_BODY = 2048;
export const CACHE_SECONDS = 3600;
/** How old a kept answer may be and still be given when GitHub cannot be asked at all. Past it the app is told
 * the counter cannot say (502), so it asks GitHub itself instead of hearing about a release that may be gone by. */
export const STALE_SECONDS = 3 * 3600;

/**
 * A version as the app sends it: "0.3.1", "v0.3.1", "0.3.1-beta.2". Bounded to a real release's shape (a major under
 * 10, a minor and patch under 100, a pre-release alpha, beta or rc with a number under 100), so the versions counted
 * cannot be made up without end. Anything else counts as "other".
 */
const VERSION = /^v?\d\.(?:0|[1-9]\d?)\.(?:0|[1-9]\d?)(?:-(?:alpha|beta|rc)\.(?:0|[1-9]\d?))?$/;
/** A short name's shape, before it is looked up in its list. */
const NAME = /^[0-9A-Za-z][0-9A-Za-z._\-/:]{0,47}$/;
/** The install id: a random id the app made once, 16 to 64 hex digits or a UUID. Never anything about the person. */
const INSTALL = /^(?:[0-9a-f]{16,64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** What a name not on its list is stored as; "auto" is what the app sends when nothing was picked. */
export const OTHER = "other";
export const AUTO = "auto";

/**
 * The only names stored as they are, per field; any other name is stored as "other". They are the built-in ones of
 * this repository: the connector's agents (services/agent-connector/src/agents/registry.ts), the models their adapters
 * list of their own and their default models, the scenes service's styles (services/scenes/styles/) and the engine's
 * failure codes (engine/src/jobs/failure-words.ts). The tests check these lists against those files, so a new agent,
 * model or style is added here in the same change (then deployed).
 */
export const KNOWN = {
  agent: [AUTO, "antigravity", "apikey", "claude", "codex", "copilot", "cursor", "gemini", "opencode", "qwen", "vibe"],
  model: [
    AUTO,
    "claude-haiku-5.5", "claude-opus-5.5", "claude-sonnet-5.5",
    "flash", "flash-lite",
    "gemini-3.8-flash", "gemini-4-hydrogen-low", "gemini-4-neon-xhigh",
    "gpt-6.1-sol",
    "haiku", "mistral-large-4-0", "mistral-medium-3.5", "opus", "pro", "sonnet",
  ],
  style: [AUTO, "atlas", "blueprint", "chalkboard", "collage", "comic", "documentary", "flat", "ink", "kinetic", "neon", "plate", "sketchnote", "terminal", "whiteboard"],
  errorCode: [
    "format_missing", "bad_settings", "bad_job", "source_missing", "no_source_text", "no_provider", "no_production",
    "maker_missing", "no_maker", "maker_unreachable", "agent_unreachable", "agent_missing", "no_agent", "pick_needed",
    "agent_signed_out", "agent_limit", "agent_dropped", "agent_error", "timed_out", "stopped", "script_refused",
    "out_of_credit", "key_refused", "over_budget", "voice_down", "not_valid", "gave_up", "draft_gone",
    "dead", "unknown",
  ],
};

/** A name as it is stored: itself when it is on the field's list, else "other". */
export const known = (field, value) => (KNOWN[field].includes(value) ? value : OTHER);

/**
 * Daily caps, so the storage cannot be grown on purpose. No address is used: the caps are counted per day in the
 * `limits` table, by name only.
 *
 *   installEvents   reports one install id may send in a day; past it, 429 and nothing counted
 *   newInstalls     install ids seen for the first time in a day; past it, a new id gets 429 (the ones already seen still count)
 *   newUsageRows    new combinations of fields in `usage` in a day; past it, a report that would add one gets 429
 *   newCheckRows    new (version, os) rows in `checks` in a day; past it, a check is counted under version "other"
 */
export const LIMITS = { installEvents: 200, newInstalls: 5000, newUsageRows: 2000, newCheckRows: 200 };

/** Every field a usage report may have. Any other field, or a field of the wrong kind, refuses the whole report. */
export const USAGE_FIELDS = {
  install: { required: true, check: (v) => typeof v === "string" && INSTALL.test(v) },
  event: { required: true, check: (v) => EVENTS.includes(v) },
  agent: { required: true, check: (v) => typeof v === "string" && NAME.test(v) },
  model: { required: true, check: (v) => typeof v === "string" && NAME.test(v) },
  style: { required: true, check: (v) => typeof v === "string" && NAME.test(v) },
  seconds: { required: true, check: (v) => Number.isFinite(v) && v >= 0 && v <= 86_400 },
  errorCode: { required: false, check: (v) => typeof v === "string" && NAME.test(v) },
  version: { required: true, check: (v) => typeof v === "string" && VERSION.test(v) },
  os: { required: true, check: (v) => OSES.includes(v) },
};

const json = (status, body, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });

/** Today in UTC as YYYY-MM-DD. */
export const dayOf = (now = new Date()) => now.toISOString().slice(0, 10);

/** The fields of GitHub's latest release that the app reads (desktop/src/update.ts releaseFrom), and nothing else. */
export function slimRelease(answer) {
  if (!answer || typeof answer !== "object" || typeof answer.tag_name !== "string") return undefined;
  const text = (v) => (typeof v === "string" ? v : null);
  const assets = Array.isArray(answer.assets)
    ? answer.assets
        .filter((a) => a && typeof a.name === "string" && typeof a.browser_download_url === "string")
        .map((a) => ({ name: a.name, browser_download_url: a.browser_download_url, size: typeof a.size === "number" ? a.size : null }))
    : [];
  return {
    tag_name: answer.tag_name,
    name: text(answer.name),
    body: text(answer.body),
    html_url: text(answer.html_url),
    tarball_url: text(answer.tarball_url),
    published_at: text(answer.published_at),
    draft: Boolean(answer.draft),
    prerelease: Boolean(answer.prerelease),
    assets,
  };
}

/**
 * The newest release, from the cache when it is under an hour old, else from GitHub. A cache is anything with
 * get(key) -> string|null and put(key, string, {expirationTtl}) (a KV namespace, or a Map-backed stand-in in tests);
 * without one, GitHub is asked every time.
 *
 * GitHub's API limits requests without a token by address, and a Worker shares its addresses with many others, so
 * the API often refuses. Then the newest tag is read from github.com's own /releases/latest redirect, which has no
 * such limit: the kept answer is given (and kept fresh) when it is that tag, else a release made from the tag alone,
 * which is all the app reads. Only when both fail is a kept answer given, and only while it is under STALE_SECONDS
 * old, so a release that has been replaced is never given as the newest for long.
 */
export async function latestRelease({ cache, fetchImpl = fetch, now = Date.now(), repo = REPO, token }) {
  const cached = cache ? await cache.get("latest") : null;
  const parsed = cached ? safeParse(cached) : undefined;
  if (parsed && now - parsed.at < CACHE_SECONDS * 1000) return parsed.release;
  const keep = async (release) => {
    // Kept a day, so a GitHub outage still has an answer for a while; fresh for an hour.
    if (cache) await cache.put("latest", JSON.stringify({ at: now, release }), { expirationTtl: 86_400 });
    return release;
  };
  try {
    const headers = { accept: "application/vnd.github+json", "user-agent": "opensourcebook-counter" };
    if (token) headers.authorization = `Bearer ${token}`;
    const answer = await fetchImpl(`https://api.github.com/repos/${repo}/releases/latest`, { headers });
    if (answer.status === 404) return null;
    if (answer.ok) {
      const release = slimRelease(await answer.json());
      if (release) return keep(release);
    }
  } catch {
    // Read the tag from github.com below.
  }
  const tag = await latestTag({ fetchImpl, repo });
  if (tag) return keep(parsed?.release?.tag_name === tag ? parsed.release : releaseOfTag(repo, tag));
  if (parsed && now - parsed.at < STALE_SECONDS * 1000) return parsed.release;
  return undefined;
}

/** The newest release's tag from github.com's /releases/latest redirect, or undefined when it does not say. */
export async function latestTag({ fetchImpl = fetch, repo = REPO }) {
  try {
    const answer = await fetchImpl(`https://github.com/${repo}/releases/latest`, {
      method: "HEAD",
      redirect: "manual",
      headers: { "user-agent": "opensourcebook-counter" },
    });
    const location = answer.headers.get("location") ?? "";
    const match = /\/releases\/tag\/([^/?#]+)$/.exec(location);
    const tag = match ? decodeURIComponent(match[1]) : "";
    return /^v?\d+\.\d+\.\d+(-(alpha|beta|rc)\.\d+)?$/.test(tag) ? tag : undefined;
  } catch {
    return undefined;
  }
}

/** A release made from its tag alone, every address on the repository's own GitHub pages: what the app reads is the tag. */
export function releaseOfTag(repo, tag) {
  return {
    tag_name: tag,
    name: tag.replace(/^v/, ""),
    body: null,
    html_url: `https://github.com/${repo}/releases/tag/${tag}`,
    tarball_url: `https://api.github.com/repos/${repo}/tarball/${tag}`,
    published_at: null,
    draft: false,
    prerelease: false,
    assets: [],
  };
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The caps' table: one row per day and name (a cap's own count, or one install id's reports). */
const LIMITS_TABLE = "CREATE TABLE IF NOT EXISTS limits (day TEXT NOT NULL, key TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, key))";
const limitsReady = new WeakSet();

/** Makes the caps' table once per database (schema.sql has it too, for a database set up from it). */
async function ensureLimits(db) {
  if (limitsReady.has(db)) return;
  await db.prepare(LIMITS_TABLE).run();
  limitsReady.add(db);
}

/** Adds one to a day's count by name and answers the new count. */
async function bump(db, day, key) {
  const row = await db
    .prepare("INSERT INTO limits (day, key, used) VALUES (?1, ?2, 1) ON CONFLICT (day, key) DO UPDATE SET used = used + 1 RETURNING used")
    .bind(day, key)
    .first();
  return Number(row?.used ?? 0);
}

/** Whether an update was made: D1 says how many rows changed. */
const changed = (result) => Number(result?.meta?.changes ?? 0) > 0;

/** GET /v1/latest: counts (day, version, os), then answers with the newest release. */
export async function handleLatest(request, env, { fetchImpl = fetch, now = new Date() } = {}) {
  const url = new URL(request.url);
  const v = url.searchParams.get("v") ?? "";
  const os = url.searchParams.get("os") ?? "";
  const version = VERSION.test(v) ? v.replace(/^v/, "") : OTHER;
  const system = OSES.includes(os) ? os : OTHER;
  if (env.DB) await countCheck(env.DB, dayOf(now), version, system);
  const release = await latestRelease({ cache: env.CACHE, fetchImpl, now: now.getTime(), repo: env.REPO || REPO, token: env.GITHUB_TOKEN });
  if (release === null) return json(404, { error: "no_release" });
  if (!release) return json(502, { error: "github_unavailable" });
  return json(200, release, { "cache-control": "public, max-age=300" });
}

/** Adds one to (day, version, os); a row that would be new past the day's cap is counted under version "other". */
async function countCheck(db, day, version, system) {
  const add = (v) =>
    db
      .prepare("INSERT INTO checks (day, version, os, count) VALUES (?1, ?2, ?3, 1) ON CONFLICT (day, version, os) DO UPDATE SET count = count + 1")
      .bind(day, v, system)
      .run();
  const updated = await db.prepare("UPDATE checks SET count = count + 1 WHERE day = ?1 AND version = ?2 AND os = ?3").bind(day, version, system).run();
  if (changed(updated)) return;
  await ensureLimits(db);
  if (version !== OTHER && (await bump(db, day, "cap:new_check_rows")) > LIMITS.newCheckRows) {
    await add(OTHER);
    return;
  }
  await add(version);
}

/** The report as known fields only, or the reason it is refused. */
export function parseUsage(text) {
  if (typeof text !== "string" || text.length > MAX_BODY) return { error: "too_large" };
  const body = safeParse(text);
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "not_json_object" };
  for (const key of Object.keys(body)) if (!Object.hasOwn(USAGE_FIELDS, key)) return { error: `unknown_field:${key.slice(0, 32)}` };
  for (const [key, rule] of Object.entries(USAGE_FIELDS)) {
    if (!(key in body)) {
      if (rule.required) return { error: `missing_field:${key}` };
      continue;
    }
    if (!rule.check(body[key])) return { error: `bad_field:${key}` };
  }
  if (body.event === "video_made" && "errorCode" in body) return { error: "bad_field:errorCode" };
  return {
    usage: {
      install: body.install,
      event: body.event,
      agent: known("agent", body.agent),
      model: known("model", body.model),
      style: known("style", body.style),
      seconds: Math.round(body.seconds),
      errorCode: "errorCode" in body ? known("errorCode", body.errorCode) : "",
      version: body.version.replace(/^v/, ""),
      os: body.os,
    },
  };
}

/**
 * POST /v1/usage: adds one to the day's count for these fields, and notes the install as seen that day. Within the
 * day's caps (LIMITS) only: past one, 429 and nothing counted.
 */
export async function handleUsage(request, env, { now = new Date() } = {}) {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) return json(415, { error: "json_only" });
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY) return json(413, { error: "too_large" });
  const text = await readCapped(request, MAX_BODY);
  if (text === undefined) return json(413, { error: "too_large" });
  const { usage, error } = parseUsage(text);
  if (error) return json(400, { error });
  if (!env.DB) return json(503, { error: "no_storage" });
  const db = env.DB;
  const day = dayOf(now);
  const u = usage;
  await ensureLimits(db);
  // The install: a new one today only within the day's cap of new ones, then at most so many reports a day each.
  const installKey = `install:${u.install}`;
  const seen = await db.prepare("SELECT used FROM limits WHERE day = ?1 AND key = ?2").bind(day, installKey).first();
  if (!seen && (await bump(db, day, "cap:new_installs")) > LIMITS.newInstalls) return limited();
  if ((await bump(db, day, installKey)) > LIMITS.installEvents) return limited();
  // The count: an existing row grows; a new row only within the day's cap of new rows.
  const keys = [day, u.event, u.agent, u.model, u.style, u.errorCode, u.version, u.os];
  const updated = await db
    .prepare(
      `UPDATE usage SET count = count + 1, seconds = seconds + ?9
       WHERE day = ?1 AND event = ?2 AND agent = ?3 AND model = ?4 AND style = ?5 AND error_code = ?6 AND version = ?7 AND os = ?8`,
    )
    .bind(...keys, u.seconds)
    .run();
  if (!changed(updated)) {
    if ((await bump(db, day, "cap:new_usage_rows")) > LIMITS.newUsageRows) return limited();
    await db
      .prepare(
        `INSERT INTO usage (day, event, agent, model, style, error_code, version, os, count, seconds)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9)
         ON CONFLICT (day, event, agent, model, style, error_code, version, os)
         DO UPDATE SET count = count + 1, seconds = seconds + ?9`,
      )
      .bind(...keys, u.seconds)
      .run();
  }
  if (!seen) await db.prepare("INSERT OR IGNORE INTO installs (day, install) VALUES (?1, ?2)").bind(day, u.install).run();
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

const limited = () => json(429, { error: "over_daily_limit" }, { "retry-after": "86400" });

/** The body as text, or undefined when it runs past `limit` bytes (a missing or false Content-Length is not trusted). */
async function readCapped(request, limit) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** The whole Worker: two routes, everything else 404. No CORS: the app asks from Node, not from a web page. */
export async function handle(request, env, options = {}) {
  const { pathname } = new URL(request.url);
  if (pathname === "/v1/latest") {
    if (request.method !== "GET" && request.method !== "HEAD") return json(405, { error: "method" }, { allow: "GET, HEAD" });
    return handleLatest(request, env, options);
  }
  if (pathname === "/v1/usage") {
    if (request.method !== "POST") return json(405, { error: "method" }, { allow: "POST" });
    return handleUsage(request, env, options);
  }
  return json(404, { error: "not_found" });
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch {
      // Nothing about the request is logged, on purpose.
      return json(500, { error: "failed" });
    }
  },
};
