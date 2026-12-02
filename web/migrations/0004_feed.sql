-- Phase 3: community feed. Forward-only and additive.

-- A post owns its own trimmed clip object in R2 (posts/<id>/clip.mp4). It never points at the private
-- analysis media, so unpublishing or deleting a post cannot expose or remove the analysis.
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  origin TEXT NOT NULL CHECK (origin IN ('upload', 'analysis')),
  video_id TEXT,                      -- analysis the clip was cut from (author's own); informational
  start_s REAL NOT NULL DEFAULT 0,
  end_s REAL NOT NULL DEFAULT 0,
  duration REAL,
  width INTEGER,
  height INTEGER,
  caption TEXT NOT NULL DEFAULT '',
  court_id TEXT REFERENCES courts(id),
  findings_json TEXT NOT NULL DEFAULT '[]',   -- snapshot of the findings the author chose to attach
  status TEXT NOT NULL CHECK (status IN ('uploading', 'processing', 'draft', 'published', 'unpublished', 'failed')),
  status_detail TEXT,
  upload_id TEXT,
  part_size INTEGER,
  size_bytes INTEGER,
  content_type TEXT,
  job_token TEXT,                     -- identifies the current trimming run; stale callbacks are ignored
  attempts INTEGER NOT NULL DEFAULT 0,
  dispatched_at INTEGER,
  rights_confirmed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER
);
CREATE INDEX posts_feed ON posts(status, published_at DESC, id);
CREATE INDEX posts_user ON posts(user_id, created_at DESC);
CREATE INDEX posts_video ON posts(video_id);

CREATE TABLE post_likes (
  post_id TEXT NOT NULL REFERENCES posts(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  parent_id TEXT,                     -- reply to a top-level comment
  kind TEXT NOT NULL DEFAULT 'comment' CHECK (kind IN ('comment', 'feedback')),
  at_s REAL,                          -- feedback: the moment in the clip it refers to
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX comments_post ON comments(post_id, created_at);

-- Reports from members about posts, comments, users or messages. Reviewed by hand.
CREATE TABLE flags (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment', 'user', 'message')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'actioned')),
  created_at INTEGER NOT NULL,
  UNIQUE (reporter_id, target_type, target_id)
);
CREATE INDEX flags_open ON flags(status, created_at);

CREATE TABLE post_parts (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  part_number INTEGER NOT NULL,
  etag TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  PRIMARY KEY (post_id, part_number)
);
