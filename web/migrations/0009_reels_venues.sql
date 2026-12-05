-- Player highlight reels, the venue directory with per-venue communities, match proposals, venue sync.
-- Additive only: nothing existing is rebuilt, so feed tags, favourites and game cards keep their court ids.

-- ---- highlight reel: one row per member -----------------------------------------------------------
-- The row carries two independent things: the draft the owner is working on (segments, the current
-- render job, the last finished draft render) and the published render. A render writes under its own
-- token prefix (reels/<id>/<token>/), so a new draft never touches the published objects.
CREATE TABLE reels (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'empty' CHECK (status IN ('empty', 'queued', 'rendering', 'ready', 'failed')),
  status_detail TEXT,
  mute INTEGER NOT NULL DEFAULT 0,
  segments_json TEXT,                 -- the edit the owner asked for; NULL: choose automatically
  edit_rev INTEGER NOT NULL DEFAULT 0,-- bumped on every change of the edit; a render belongs to one rev
  job_token TEXT,                     -- the render run in flight; callbacks of any other run are ignored
  job_rev INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  dispatched_at INTEGER,
  draft_token TEXT,                   -- last finished draft render
  draft_rev INTEGER,
  draft_duration REAL,
  draft_width INTEGER,
  draft_height INTEGER,
  draft_segments_json TEXT,           -- what that render contains, in order
  pub_token TEXT,                     -- the render other members see
  pub_duration REAL,
  pub_width INTEGER,
  pub_height INTEGER,
  published_at INTEGER,
  rights_confirmed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX reels_status ON reels(status, updated_at);

CREATE TABLE reel_sources (
  id TEXT PRIMARY KEY,
  reel_id TEXT NOT NULL REFERENCES reels(id),
  kind TEXT NOT NULL CHECK (kind IN ('video', 'upload')),
  video_id TEXT,                      -- kind = video: one of the owner's own analysed uploads
  title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('uploading', 'ready')),
  upload_id TEXT,
  part_size INTEGER,
  size_bytes INTEGER,
  content_type TEXT,
  duration REAL,                      -- learned from the media service on the first render
  has_audio INTEGER,
  candidates_json TEXT,               -- excerpts the service considered, for "replace"
  created_at INTEGER NOT NULL
);
CREATE INDEX reel_sources_reel ON reel_sources(reel_id, created_at);
CREATE TABLE reel_parts (
  source_id TEXT NOT NULL REFERENCES reel_sources(id) ON DELETE CASCADE,
  part_number INTEGER NOT NULL,
  etag TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  PRIMARY KEY (source_id, part_number)
);

-- ---- venue directory --------------------------------------------------------------------------------
-- `courts` stays the canonical venue record (its ids are referenced by posts, games and favourites).
-- status: active = verified venue; suggested = a member's suggestion or a discovered candidate that
-- waits for review; rejected = not a venue, or merged into another one (merged_into).
ALTER TABLE courts ADD COLUMN name_he TEXT;
ALTER TABLE courts ADD COLUMN name_en TEXT;
ALTER TABLE courts ADD COLUMN aliases TEXT NOT NULL DEFAULT '';      -- newline-separated other names
ALTER TABLE courts ADD COLUMN search_lc TEXT NOT NULL DEFAULT '';    -- lower-cased names, aliases and city
ALTER TABLE courts ADD COLUMN description TEXT;
ALTER TABLE courts ADD COLUMN address TEXT;
ALTER TABLE courts ADD COLUMN lat REAL;
ALTER TABLE courts ADD COLUMN lng REAL;
ALTER TABLE courts ADD COLUMN phone TEXT;
ALTER TABLE courts ADD COLUMN website TEXT;
ALTER TABLE courts ADD COLUMN booking_url TEXT;
ALTER TABLE courts ADD COLUMN booking_app_url TEXT;
ALTER TABLE courts ADD COLUMN courts_n INTEGER;
-- where each detail came from and when somebody last verified it: {"phone": {"source": "venue", "verifiedAt": 0}, ...}
ALTER TABLE courts ADD COLUMN details_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE courts ADD COLUMN source TEXT NOT NULL DEFAULT 'first_party';   -- first_party | member | osm | google | admin
ALTER TABLE courts ADD COLUMN evidence_json TEXT;                    -- why a candidate was proposed / what it may duplicate
ALTER TABLE courts ADD COLUMN verified_at INTEGER;
ALTER TABLE courts ADD COLUMN verified_by TEXT;
ALTER TABLE courts ADD COLUMN merged_into TEXT;
ALTER TABLE courts ADD COLUMN closed_at INTEGER;                     -- verified closure: the community stays, read-only
ALTER TABLE courts ADD COLUMN updated_at INTEGER;
UPDATE courts SET search_lc = lower(name || ' ' || IFNULL(city, '')), verified_at = created_at, updated_at = created_at WHERE status = 'active';
UPDATE courts SET search_lc = lower(name || ' ' || IFNULL(city, '')), source = 'member', updated_at = created_at WHERE status != 'active';
CREATE INDEX courts_city ON courts(status, city);

-- A venue can be known to a provider under several ids over time; an id belongs to one venue.
CREATE TABLE venue_external (
  provider TEXT NOT NULL,             -- osm | google
  external_id TEXT NOT NULL,
  court_id TEXT NOT NULL REFERENCES courts(id),
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (provider, external_id)
);
CREATE INDEX venue_external_court ON venue_external(court_id);

-- One community per venue, for ever: the primary key is what makes creation idempotent.
CREATE TABLE venue_communities (
  court_id TEXT PRIMARY KEY REFERENCES courts(id),
  conversation_id TEXT NOT NULL UNIQUE REFERENCES conversations(id),
  created_at INTEGER NOT NULL
);
ALTER TABLE conversation_members ADD COLUMN muted INTEGER NOT NULL DEFAULT 0;

CREATE TABLE venue_reports (
  id TEXT PRIMARY KEY,
  court_id TEXT NOT NULL REFERENCES courts(id),
  reporter_id TEXT NOT NULL REFERENCES users(id),
  field TEXT NOT NULL CHECK (field IN ('phone', 'address', 'booking', 'website', 'closed', 'other')),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at INTEGER NOT NULL,
  UNIQUE (court_id, reporter_id, field)
);
CREATE INDEX venue_reports_open ON venue_reports(status, created_at);

-- ---- match proposals: the existing game card, with what a venue community needs ------------------------
ALTER TABLE games ADD COLUMN court_no TEXT;
ALTER TABLE games ADD COLUMN level TEXT;
ALTER TABLE games ADD COLUMN full_announced INTEGER NOT NULL DEFAULT 0;

-- ---- scheduled discovery --------------------------------------------------------------------------------
CREATE TABLE venue_sync_runs (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('cron', 'manual')),
  status TEXT NOT NULL CHECK (status IN ('running', 'done', 'capped', 'failed')),
  step INTEGER NOT NULL DEFAULT 0,            -- checkpoint: index into the provider's search plan
  page_token TEXT,                            -- checkpoint inside one search
  requests INTEGER NOT NULL DEFAULT 0,
  request_cap INTEGER NOT NULL,
  results INTEGER NOT NULL DEFAULT 0,
  matched INTEGER NOT NULL DEFAULT 0,
  candidates INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,         -- backoff: do not continue before this
  error TEXT,
  started_at INTEGER NOT NULL,
  heartbeat_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX venue_sync_runs_status ON venue_sync_runs(status, started_at);
-- what was searched, so coverage and gaps can be reported
CREATE TABLE venue_sync_areas (
  provider TEXT NOT NULL,
  area TEXT NOT NULL,
  query TEXT NOT NULL,
  run_id TEXT NOT NULL,
  results INTEGER NOT NULL DEFAULT 0,
  capped INTEGER NOT NULL DEFAULT 0,          -- the provider had more results than it returns for one search
  searched_at INTEGER NOT NULL,
  PRIMARY KEY (provider, area, query)
);
CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
