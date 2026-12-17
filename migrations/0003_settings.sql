-- Currently holds only the time of the last full backup (last_backup_at).
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
