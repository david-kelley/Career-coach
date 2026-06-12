// Hand-written SQL migrations, embedded so the bundled server has no
// runtime file dependencies. Applied in order by name; tracked in _migrations.
export const migrations: { name: string; sql: string }[] = [
  {
    name: '0000_init',
    sql: `
CREATE TABLE settings (
  id INTEGER PRIMARY KEY,
  passcode_hash TEXT,
  check_interval_hours INTEGER NOT NULL DEFAULT 6,
  notify_email TEXT,
  vapid_public_key TEXT,
  vapid_private_key TEXT,
  last_check_at INTEGER
);
INSERT INTO settings (id) VALUES (1);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE libraries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  libby_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  website_id INTEGER,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  author TEXT,
  isbn13 TEXT,
  overdrive_title_id TEXT,
  cover_url TEXT,
  status TEXT NOT NULL DEFAULT 'watching',
  source TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE book_library_state (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  in_catalog INTEGER NOT NULL DEFAULT 0,
  is_available INTEGER NOT NULL DEFAULT 0,
  is_holdable INTEGER NOT NULL DEFAULT 0,
  owned_copies INTEGER,
  available_copies INTEGER,
  holds_count INTEGER,
  estimated_wait_days INTEGER,
  checked_at INTEGER,
  became_available_at INTEGER
);
CREATE UNIQUE INDEX book_library_unique ON book_library_state (book_id, library_id);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER REFERENCES books(id) ON DELETE SET NULL,
  library_id INTEGER REFERENCES libraries(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  channel TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);

CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE import_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id TEXT NOT NULL,
  raw_line TEXT NOT NULL,
  parsed_title TEXT,
  parsed_author TEXT,
  candidates_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  book_id INTEGER REFERENCES books(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
`,
  },
  {
    name: '0001_book_enrichment',
    sql: `
ALTER TABLE books ADD COLUMN rating REAL;
ALTER TABLE books ADD COLUMN rating_count INTEGER;
ALTER TABLE books ADD COLUMN description TEXT;
ALTER TABLE books ADD COLUMN published_year INTEGER;
`,
  },
];
