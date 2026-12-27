CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  share_token TEXT NOT NULL UNIQUE,
  link_open INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE drafts (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  number INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  upload_id TEXT,
  fps REAL NOT NULL,
  duration_seconds REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('uploading','ready')),
  created_at INTEGER NOT NULL,
  UNIQUE (job_id, number)
);
CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL REFERENCES drafts(id),
  parent_id TEXT REFERENCES comments(id),
  frame INTEGER NOT NULL,
  author TEXT NOT NULL,
  body TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX comments_by_draft ON comments (draft_id, frame, created_at);
