CREATE TABLE IF NOT EXISTS password_recovery_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_password_recovery_codes_user
  ON password_recovery_codes(user_id, used_at);
