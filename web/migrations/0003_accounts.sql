-- Accounts, profiles, courts, level assessments and private doubles sharing.
-- Forward-only and additive: existing device users keep working (username NULL = anonymous device user).

ALTER TABLE users ADD COLUMN username TEXT;                 -- as typed; unique case-insensitively below
ALTER TABLE users ADD COLUMN username_lc TEXT;
ALTER TABLE users ADD COLUMN password_hash TEXT;            -- pbkdf2-sha256$<iterations>$<salt b64url>$<hash b64url>
ALTER TABLE users ADD COLUMN email TEXT;                    -- private; never part of a public profile
ALTER TABLE users ADD COLUMN email_verified_at INTEGER;
ALTER TABLE users ADD COLUMN display_name TEXT;
ALTER TABLE users ADD COLUMN city TEXT;
ALTER TABLE users ADD COLUMN age INTEGER;
ALTER TABLE users ADD COLUMN gender TEXT;
ALTER TABLE users ADD COLUMN hand TEXT;
ALTER TABLE users ADD COLUMN style TEXT;
ALTER TABLE users ADD COLUMN visibility_json TEXT;          -- {"city":true,...}: which profile details other members see
ALTER TABLE users ADD COLUMN registered_at INTEGER;
CREATE UNIQUE INDEX users_username ON users(username_lc) WHERE username_lc IS NOT NULL;
CREATE UNIQUE INDEX users_email ON users(email) WHERE email IS NOT NULL AND email_verified_at IS NOT NULL;

-- Server-managed sessions for registered accounts. Only the hash of the cookie token is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE login_attempts (
  key TEXT NOT NULL,                                        -- username_lc or ip
  at INTEGER NOT NULL
);
CREATE INDEX login_attempts_key ON login_attempts(key, at);

CREATE TABLE email_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('verify', 'reset')),
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

-- Local development and tests only: mail that would have been sent. Never written in production.
CREATE TABLE outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- One court directory for favourite courts, feed tags and game cards.
CREATE TABLE courts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suggested', 'rejected')),
  suggested_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX courts_status ON courts(status, name);
CREATE TABLE user_courts (
  user_id TEXT NOT NULL REFERENCES users(id),
  court_id TEXT NOT NULL REFERENCES courts(id),
  PRIMARY KEY (user_id, court_id)
);
-- Seed: the two venue names that appear on the project's own sample footage. The list is maintained by
-- hand (docs/community.md); members can suggest a missing court.
INSERT INTO courts (id, name, city, status, created_at) VALUES
  ('c_padeltime', 'Padel Time', NULL, 'active', 0),
  ('c_padelgametime', 'Padel Game Time', NULL, 'active', 0);

CREATE TABLE level_assessments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  answers_json TEXT NOT NULL,
  level REAL NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX level_user ON level_assessments(user_id, created_at DESC);

-- Private doubles sharing. An accepted invite gives the partner their own video row (own player selection,
-- points and report) that points at the original's processed media instead of processing it again.
ALTER TABLE videos ADD COLUMN media_id TEXT;                -- NULL: this row owns its media; else the original video id
ALTER TABLE videos ADD COLUMN shared_by TEXT;               -- owner user id of the original, for shared copies
CREATE INDEX videos_media ON videos(media_id);
CREATE TABLE video_shares (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  accepted_by TEXT REFERENCES users(id),
  accepted_video_id TEXT,
  accepted_at INTEGER
);
CREATE INDEX video_shares_video ON video_shares(video_id);
