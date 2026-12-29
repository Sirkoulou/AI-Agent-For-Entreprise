PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  is_base INTEGER NOT NULL DEFAULT 0,          -- Stagiaire, Administrateur
  is_admin INTEGER NOT NULL DEFAULT 0,
  can_manage_calendar INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_changed_at TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending','approved','refused')),
  role_id INTEGER REFERENCES roles(id),         -- un seul rôle ; NULL tant que non approuvé
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  approved_at TEXT,
  valid_until TEXT,                             -- NULL hors rôle Stagiaire
  deactivated_at TEXT,
  deleted_at TEXT,
  purge_at TEXT,
  deleted_email TEXT,
  recovery_codes_acknowledged_at TEXT
);

CREATE TABLE IF NOT EXISTS knowledge_folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  is_hidden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS role_folders (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  folder_id INTEGER NOT NULL REFERENCES knowledge_folders(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, folder_id)
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folder_id INTEGER NOT NULL REFERENCES knowledge_folders(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  file_path TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('pdf','docx','txt')),
  indexing_status TEXT NOT NULL DEFAULT 'indexing' CHECK (indexing_status IN ('indexing','indexed','failed')),
  page_count INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  is_read_only INTEGER NOT NULL DEFAULT 0,      -- limite de contexte atteinte
  is_archived INTEGER NOT NULL DEFAULT 0,       -- discussion ouverte depuis l'historique
  imported_from_id INTEGER REFERENCES conversations(id)
);

CREATE TABLE IF NOT EXISTS conversation_context (
  conversation_id INTEGER PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  summary TEXT,
  cache_json TEXT,
  token_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  author TEXT NOT NULL CHECK (author IN ('user','assistant')),
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','report','file','out_of_corpus','error')),
  content TEXT NOT NULL,
  cited_sources TEXT,                            -- JSON : [{doc_id,title,page}]
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  content_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE IF NOT EXISTS imported_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organizer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  starts_at TEXT NOT NULL,
  location TEXT
);

CREATE TABLE IF NOT EXISTS event_participants (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (event_id, user_id)               -- aucun statut de réponse : pas de refus possible
);

CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,   -- NULL = rappel global
  offset_minutes INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('global','personal'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('invitation','reminder','expiry','registration','reactivation','indexing')),
  title TEXT NOT NULL,
  body TEXT,
  target TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read);

CREATE TABLE IF NOT EXISTS reactivation_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT,
  requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','refused')),
  decided_by INTEGER REFERENCES users(id),
  decided_at TEXT
);

CREATE TABLE IF NOT EXISTS account_policy (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  validity_value INTEGER NOT NULL DEFAULT 3,
  validity_unit TEXT NOT NULL DEFAULT 'months' CHECK (validity_unit IN ('days','weeks','months')),
  auto_deactivate INTEGER NOT NULL DEFAULT 1,
  reactivation_window_hours INTEGER NOT NULL DEFAULT 48
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS password_recovery_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_password_recovery_codes_user
  ON password_recovery_codes(user_id, used_at);

CREATE TABLE IF NOT EXISTS faq_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  position INTEGER NOT NULL,
  text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS unanswered_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  occurrences INTEGER NOT NULL DEFAULT 1,
  last_asked_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'to_document' CHECK (status IN ('to_document','in_progress','handled'))
);

CREATE TABLE IF NOT EXISTS llm_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  model_name TEXT NOT NULL,
  temperature REAL NOT NULL DEFAULT 0.4,
  top_p REAL NOT NULL DEFAULT 0.9,
  repeat_penalty REAL NOT NULL DEFAULT 1.1,
  max_tokens INTEGER NOT NULL DEFAULT 1024,
  confidence_threshold REAL NOT NULL DEFAULT 0.6
);
