-- MyPadelCoach initial schema
-- Times are unix epoch milliseconds. Video timeline values are seconds (REAL) on the normalized playback timeline.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  locale TEXT NOT NULL DEFAULT 'he',
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE videos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  filename TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_type TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('clip', 'match')),
  mode TEXT NOT NULL CHECK (mode IN ('good', 'bad', 'open', 'points', 'match')),
  focus TEXT NOT NULL DEFAULT '[]',          -- JSON array of focus keys
  level TEXT NOT NULL DEFAULT 'beginner' CHECK (level IN ('beginner', 'advanced')),
  status TEXT NOT NULL CHECK (status IN ('uploading', 'uploaded', 'processing', 'needs_identity', 'analyzing', 'ready', 'failed', 'deleting')),
  status_detail TEXT,
  source_key TEXT NOT NULL,
  upload_id TEXT,                            -- R2 multipart upload id while uploading
  part_size INTEGER NOT NULL,
  playback_key TEXT,
  input_key TEXT,                            -- analysis_input.json in R2
  duration REAL,
  width INTEGER,
  height INTEGER,
  probe_json TEXT,
  quality_json TEXT,
  identity_json TEXT,                        -- {"subject": trackId, "partner": trackId, "aliases": {trackId: role}}
  analysis_rev INTEGER NOT NULL DEFAULT 0,   -- bumped on every correction; stale analysis results are discarded
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX videos_user ON videos(user_id, created_at DESC);

CREATE TABLE upload_parts (
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  part_number INTEGER NOT NULL,
  etag TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  PRIMARY KEY (video_id, part_number)
);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('ingest', 'analyze')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'dispatched', 'running', 'succeeded', 'failed', 'cancelled')),
  stage TEXT,
  progress REAL NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  rev INTEGER NOT NULL DEFAULT 0,            -- analysis_rev the job was created for
  point_ids TEXT,                            -- JSON array; null = all points
  error TEXT,
  retryable INTEGER NOT NULL DEFAULT 1,
  lease_token TEXT,                          -- changes on every dispatch; callbacks must present the current one
  heartbeat_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX jobs_video ON jobs(video_id, created_at DESC);
CREATE INDEX jobs_status ON jobs(status, heartbeat_at);

CREATE TABLE points (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  start_s REAL NOT NULL,
  end_s REAL NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('auto', 'user')),
  confidence TEXT,
  play_json TEXT,                            -- media-service evidence about whether this interval is play
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'analyzed', 'partial', 'skipped', 'unconfirmed', 'failed')),
  status_detail TEXT,
  rev INTEGER NOT NULL DEFAULT 0,            -- analysis_rev of the stored result
  result_json TEXT,                          -- PointAnalysis (observations + findings)
  updated_at INTEGER NOT NULL
);
CREATE INDEX points_video ON points(video_id, idx);

CREATE TABLE reports (
  video_id TEXT PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL,
  report_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Tombstones make deletion final: late callbacks / queue messages for these ids are ignored.
CREATE TABLE deleted_videos (
  video_id TEXT PRIMARY KEY,
  deleted_at INTEGER NOT NULL
);
