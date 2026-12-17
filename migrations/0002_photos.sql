-- The files themselves are kept in R2, under <deal id>/<photo id>.
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL REFERENCES deals (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  file_key TEXT NOT NULL,
  thumb_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX photos_by_deal ON photos (deal_id, position);
