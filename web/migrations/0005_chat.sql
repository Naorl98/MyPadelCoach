-- Phase 4: direct and group chat, blocking, game coordination. Forward-only and additive.

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('direct', 'group')),
  title TEXT,                         -- groups only
  direct_key TEXT UNIQUE,             -- direct only: the two user ids, sorted, so a pair has one conversation
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  last_message_at INTEGER NOT NULL
);

-- state: active   - can read and write
--        requested - direct first contact: the recipient decides (message request)
--        invited   - group invitation not answered yet
--        declined / left / removed - no access
CREATE TABLE conversation_members (
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  state TEXT NOT NULL CHECK (state IN ('active', 'requested', 'invited', 'declined', 'left', 'removed')),
  invited_by TEXT,
  last_read_id INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX conversation_members_user ON conversation_members(user_id, state);

-- id is the pagination cursor and the unread marker
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('text', 'post', 'game', 'system')),
  body TEXT NOT NULL DEFAULT '',
  ref_id TEXT,                        -- post id or game id
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX messages_conv ON messages(conversation_id, id);

CREATE TABLE blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id),
  blocked_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX blocks_blocked ON blocks(blocked_id);

-- "קובעים משחק": coordinates who is coming. It does not book a court.
CREATE TABLE games (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  organizer_id TEXT NOT NULL REFERENCES users(id),
  court_id TEXT NOT NULL REFERENCES courts(id),
  starts_at INTEGER NOT NULL,         -- UTC ms; entered and shown in Israel time
  capacity INTEGER NOT NULL CHECK (capacity BETWEEN 2 AND 12),
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'cancelled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX games_conv ON games(conversation_id, updated_at);

CREATE TABLE game_players (
  game_id TEXT NOT NULL REFERENCES games(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, user_id)
);
