-- Followers, private profiles, avatars, session labels and account deletion.
-- Forward-only and additive: every existing profile stays public and keeps its posts, likes and chats.

ALTER TABLE users ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0;   -- 1: only approved followers see the posts
ALTER TABLE users ADD COLUMN avatar_rev INTEGER;                      -- NULL: no picture; otherwise the upload time (cache key)
ALTER TABLE users ADD COLUMN deleted_at INTEGER;                      -- set when the account was deleted; the row stays so messages keep an author

-- follower -> followee. 'pending' is a request to a private profile that waits for approval.
CREATE TABLE follows (
  follower_id TEXT NOT NULL REFERENCES users(id),
  followee_id TEXT NOT NULL REFERENCES users(id),
  state TEXT NOT NULL CHECK (state IN ('pending', 'active')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX follows_followee ON follows(followee_id, state);

-- shown in "connected devices"; the raw user-agent string, shortened
ALTER TABLE sessions ADD COLUMN label TEXT;
