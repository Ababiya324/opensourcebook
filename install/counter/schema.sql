-- The counter's tables. Counts only: no address, no text beyond the short names the app sends.
-- Apply with: npx wrangler d1 execute opensourcebook-counter --remote --file=schema.sql

-- One row per day, version and system: how many update checks came in.
CREATE TABLE IF NOT EXISTS checks (
  day TEXT NOT NULL,
  version TEXT NOT NULL,
  os TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, version, os)
);

-- One row per day and combination of fields: how many videos were made or failed, and their seconds added up.
CREATE TABLE IF NOT EXISTS usage (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  agent TEXT NOT NULL,
  model TEXT NOT NULL,
  style TEXT NOT NULL,
  error_code TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL,
  os TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  seconds INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event, agent, model, style, error_code, version, os)
);

-- Which random install ids sent a report on a day, so a day has a count of installs in use.
-- Rows older than 90 days can be deleted (see README); the counts above stay.
CREATE TABLE IF NOT EXISTS installs (
  day TEXT NOT NULL,
  install TEXT NOT NULL,
  PRIMARY KEY (day, install)
);

CREATE TABLE IF NOT EXISTS limits (day TEXT NOT NULL, key TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, key));
