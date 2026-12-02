-- Sign-in by e-mail and password, with a short verification code. Forward-only and additive.
-- Existing rows are untouched: accounts that have only a username keep their credentials and add an
-- address after signing in with them; anonymous device users keep their analyses and attach them by
-- registering or signing in from the same device.

-- One open code per user. Issuing a new code replaces the row, which invalidates the previous code.
CREATE TABLE email_codes (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  email TEXT NOT NULL,                 -- the address being verified (for a verified user: the new address)
  code_hash TEXT,                      -- HMAC of the code; NULL when there is nothing to redeem
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, -- wrong or right guesses against this code
  last_sent_at INTEGER NOT NULL,
  window_start INTEGER NOT NULL,       -- start of the current resend window
  sent_in_window INTEGER NOT NULL DEFAULT 1
);

-- Set when a registration starts and cleared when its address is verified. Rows that stay pending and own
-- nothing are removed by the scheduled sweep. NULL for every existing user.
ALTER TABLE users ADD COLUMN pending_since INTEGER;
CREATE INDEX users_email_lookup ON users(email) WHERE email IS NOT NULL;
CREATE INDEX users_pending ON users(pending_since) WHERE pending_since IS NOT NULL;
