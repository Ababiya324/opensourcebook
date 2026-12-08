# The counter

A tiny Cloudflare Worker at `https://api.opensourcebook.app` that does two things:

- **Update check.** Tells the app the newest version, and counts how many checks came in by day, version and system.
- **Usage counts.** For people who turn usage counts on: one report per video made or failed, added to a daily count.

It never reads, logs or stores the address a request comes from. Logs are off in `wrangler.jsonc`. There is no CORS: the app asks from Node, not from a web page.

The counter never decides what the app downloads: the app reads only the version (`tag_name`) from its answer, ignores it unless it is newer than the one in place, and builds every download address itself from its own GitHub repository (`desktop/src/update.ts`).

## Files

| Path | What it is |
|---|---|
| `worker.js` | The Worker. Plain JS, no dependencies. The handlers take their storage and `fetch` as arguments so they test without Cloudflare |
| `schema.sql` | The tables: `checks`, `usage`, `installs`. The Worker also makes the `limits` table of its daily caps when it is missing |
| `wrangler.jsonc` | The config, with two placeholders to fill in (the D1 id and the KV id). No secrets, no account id |
| `test/counter.test.mjs` | The tests: `node --test install/counter/test/counter.test.mjs` from the repo root |

## The two endpoints

### `GET /v1/latest?v=<version>&os=<mac|windows|linux>`

Answers `200` with GitHub's latest release, cut down to a few fields (the app uses only `tag_name`):

```json
{
  "tag_name": "v0.3.1",
  "name": "0.3.1",
  "body": "release notes in Markdown",
  "html_url": "https://github.com/.../releases/tag/v0.3.1",
  "tarball_url": "https://api.github.com/repos/.../tarball/v0.3.1",
  "published_at": "2026-12-07T00:00:00Z",
  "draft": false,
  "prerelease": false,
  "assets": [{ "name": "opensourcebook-app.tar.gz", "browser_download_url": "https://...", "size": 123 }]
}
```

`404 {"error":"no_release"}` when there is no release yet. `502 {"error":"github_unavailable"}` when GitHub cannot say and nothing recent is kept; the app then asks GitHub itself. GitHub is asked at most once an hour (kept in KV). Its API limits requests without a token by address, and a Worker shares its addresses, so it often refuses: then the newest tag is read from the `Location` of `github.com/<repo>/releases/latest`, which has no such limit, and the answer is the kept one when it is that tag, else one made from the tag (no notes, no assets: the app reads only `tag_name`). Only when both fail is a kept answer given, and only while it is under three hours old, so a release that has been replaced is never given as the newest for long. A `GITHUB_TOKEN` secret (`npx wrangler secret put GITHUB_TOKEN`, a fine-grained token with no permissions beyond public read) lifts the API's limit, so full answers come back.

Counted: one row per `(day, version, os)`. A version or system it does not know is counted as `other`. A version is a real release's shape only: a major from 0 to 9, a minor and patch from 0 to 99, and an optional `-alpha.N`, `-beta.N` or `-rc.N` (N under 100). Past the day's cap of new rows (below), a check is still answered and counted under `other`.

### `POST /v1/usage`

`Content-Type: application/json`, body at most 2 KB:

```json
{
  "install": "9f1c2a7b4e6d8f0a1b2c3d4e5f607182",
  "event": "video_made",
  "agent": "claude",
  "model": "opus",
  "style": "chalkboard",
  "seconds": 94,
  "version": "0.3.1",
  "os": "mac"
}
```

| Field | Rule |
|---|---|
| `install` | Required. A random id the app makes once: 16 to 64 lowercase hex digits, or a lowercase UUID |
| `event` | Required. `video_made` or `video_failed` |
| `agent`, `model`, `style` | Required. 1 to 48 characters: letters, digits and `. _ - / :`, starting with a letter or digit. Stored as it is only when it is on the field's list in `KNOWN` (worker.js), else as `other` |
| `seconds` | Required. A number from 0 to 86400 (rounded) |
| `errorCode` | Only with `video_failed`, optional. Same rule as `agent`, and the same: on its list, else `other` |
| `version` | Required. `0.3.1`, `v0.3.1` or `0.3.1-beta.2`, within the bounds above |
| `os` | Required. `mac`, `windows` or `linux` |

Any other field, or a field that breaks its rule, refuses the whole report. Answers:

- `204` counted, no body.
- `400 {"error":"unknown_field:<name>" | "missing_field:<name>" | "bad_field:<name>" | "not_json_object"}`
- `413 {"error":"too_large"}`, `415 {"error":"json_only"}`, `405` for another method, `404` for another path.
- `429 {"error":"over_daily_limit"}` past a daily cap (below): nothing counted.

Stored: the day's count and added-up seconds for that exact set of fields, and `(day, install)` once per day so a day has a count of installs in use. Nothing else.

### The fixed lists

`KNOWN` in `worker.js` holds the only names stored as they are, per field: the connector's agents, the models their adapters list of their own (and their default models), the scenes styles and the engine's failure codes. The app itself sends a name only when it is one of its built-in ones, else `other` (`engine/src/usage-stats.ts`); the counter checks again. The tests compare `KNOWN` with those files, so a new agent, model or style fails them until it is added here; deploy again after.

### Daily caps

So the tables cannot be grown on purpose, without using the address a request comes from. Counted per UTC day in the `limits` table, by name only (`LIMITS` in `worker.js`):

| Cap | Default | Past it |
|---|---|---|
| Reports from one install id | 200 | `429`, nothing counted |
| New install ids | 5,000 | a new id gets `429`; ids already seen that day still count |
| New rows in `usage` | 2,000 | a report that would add a row gets `429`; existing rows still count |
| New rows in `checks` | 200 | the check is answered and counted under version `other` |

The `limits` table is made by the Worker when it is missing:

```sql
CREATE TABLE IF NOT EXISTS limits (day TEXT NOT NULL, key TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, key));
```

## Why D1

D1 (Cloudflare's SQLite) is on the free plan (100,000 writes and 5 million reads a day), keeps plain counts that `wrangler d1 execute` reads with SQL, and needs no API token to read. Analytics Engine would also work but is read through an HTTP SQL API with an account id and a token. KV alone cannot add one to a count safely when two requests come at once. KV is used only to keep GitHub's answer for an hour.

## Deploy (once)

From this folder, signed in to the Cloudflare account that holds `opensourcebook.app` (`npx wrangler login`):

```sh
cd install/counter

# 1. The database. Copy the database_id it prints into wrangler.jsonc.
npx wrangler d1 create opensourcebook-counter

# 2. The tables.
npx wrangler d1 execute opensourcebook-counter --remote --file=schema.sql

# 3. The cache for GitHub's answer. Copy the id it prints into wrangler.jsonc.
npx wrangler kv namespace create opensourcebook-counter-cache

# 4. Optional: a GitHub token with no scopes, so GitHub's rate limit is never hit.
npx wrangler secret put GITHUB_TOKEN

# 5. Put it live. The custom domain api.opensourcebook.app is made by this step (DNS record and certificate).
npx wrangler deploy
```

Check:

```sh
curl -s "https://api.opensourcebook.app/v1/latest?v=0.3.0&os=mac" | head -c 300
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://api.opensourcebook.app/v1/usage \
  -H "content-type: application/json" \
  -d '{"install":"00000000000000000000000000000000","event":"video_made","agent":"test","model":"test","style":"test","seconds":1,"version":"0.0.0","os":"mac"}'
```

The second should print `204`. Its names are not on the lists, so it is stored as `other`; delete that test row afterwards: `DELETE FROM usage WHERE version = '0.0.0';`.

After a change to `worker.js`: `npx wrangler deploy` again. After a change to `schema.sql`: run step 2 again.

## Reading the counts

```sh
# Update checks per day and version, last 14 days
npx wrangler d1 execute opensourcebook-counter --remote --command \
  "SELECT day, version, os, count FROM checks WHERE day >= date('now','-14 day') ORDER BY day DESC, count DESC"

# Videos made and failed per day
npx wrangler d1 execute opensourcebook-counter --remote --command \
  "SELECT day, event, SUM(count) AS videos, ROUND(SUM(seconds)*1.0/SUM(count)) AS avg_seconds FROM usage GROUP BY day, event ORDER BY day DESC"

# Success rate by agent and model, last 30 days
npx wrangler d1 execute opensourcebook-counter --remote --command \
  "SELECT agent, model, SUM(CASE WHEN event='video_made' THEN count END) AS made, SUM(CASE WHEN event='video_failed' THEN count END) AS failed FROM usage WHERE day >= date('now','-30 day') GROUP BY agent, model ORDER BY made DESC"

# Most common errors
npx wrangler d1 execute opensourcebook-counter --remote --command \
  "SELECT error_code, SUM(count) AS n FROM usage WHERE event='video_failed' GROUP BY error_code ORDER BY n DESC LIMIT 20"

# Installs in use per day
npx wrangler d1 execute opensourcebook-counter --remote --command \
  "SELECT day, COUNT(*) AS installs FROM installs GROUP BY day ORDER BY day DESC LIMIT 30"
```

The Cloudflare dashboard (Workers & Pages > D1 > opensourcebook-counter > Console) runs the same SQL.

Install ids are only needed for the daily count of installs, and the caps' rows only for their day. To drop old ones now and then:

```sh
npx wrangler d1 execute opensourcebook-counter --remote --command "DELETE FROM installs WHERE day < date('now','-90 day')"
npx wrangler d1 execute opensourcebook-counter --remote --command "DELETE FROM limits WHERE day < date('now','-2 day')"
```
