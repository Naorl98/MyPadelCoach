-- Second-hand padel rackets: listings by members, five photos per listing, contact through chat.
-- Additive. The only existing table touched is `flags`, rebuilt with the same rows so a listing can be reported.

CREATE TABLE listings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  brand TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  shape TEXT CHECK (shape IN ('round', 'teardrop', 'diamond', 'unknown')),
  price_ils INTEGER,
  description TEXT NOT NULL DEFAULT '',
  condition TEXT CHECK (condition IN ('new', 'like_new', 'good', 'fair', 'worn')),
  damage TEXT CHECK (damage IN ('none_known', 'has')),     -- NULL until the seller answers; 'none_known' is an explicit statement
  damage_note TEXT NOT NULL DEFAULT '',                    -- wear, cracks, chips, repairs
  matches_kind TEXT CHECK (matches_kind IN ('exact', 'approx', 'unknown')),
  matches_n INTEGER,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'sold')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  sold_at INTEGER
);
CREATE INDEX listings_browse ON listings(status, published_at);
CREATE INDEX listings_user ON listings(user_id, created_at);

-- one row per required angle; the object lives in R2 under listings/<listing>/<angle>
CREATE TABLE listing_photos (
  listing_id TEXT NOT NULL REFERENCES listings(id),
  angle TEXT NOT NULL CHECK (angle IN ('front', 'back', 'right', 'left', 'top')),
  rev INTEGER NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  PRIMARY KEY (listing_id, angle)
);

CREATE TABLE flags_new (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment', 'user', 'message', 'listing')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'actioned')),
  created_at INTEGER NOT NULL,
  UNIQUE (reporter_id, target_type, target_id)
);
INSERT INTO flags_new (id, reporter_id, target_type, target_id, reason, note, status, created_at)
  SELECT id, reporter_id, target_type, target_id, reason, note, status, created_at FROM flags;
DROP TABLE flags;
ALTER TABLE flags_new RENAME TO flags;
CREATE INDEX flags_open ON flags(status, created_at);
