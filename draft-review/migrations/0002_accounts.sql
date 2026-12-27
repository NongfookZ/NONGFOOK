CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
-- Browser sessions and Resolve panels. Only hashes of the secrets are kept.
CREATE TABLE tokens (
  hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('session','panel')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX tokens_by_user ON tokens (user_id, kind);
-- user_id set: a password reset for that person.
CREATE TABLE invites (
  hash TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
-- Panels waiting for someone to allow them in the browser.
CREATE TABLE connects (
  hash TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  user_id TEXT REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE attempts (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
-- Empty only for jobs made before accounts existed; the first account takes them.
ALTER TABLE jobs ADD COLUMN owner_id TEXT REFERENCES users(id);
CREATE INDEX jobs_by_owner ON jobs (owner_id, created_at);
