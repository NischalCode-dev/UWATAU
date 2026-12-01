const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");

const databasePath = path.resolve(process.env.DATABASE_PATH || "./database/orbit.sqlite");
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new Database(databasePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY,
    youtube_id TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    thumbnail_path TEXT,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    popular INTEGER NOT NULL DEFAULT 1 CHECK (popular IN (0, 1)),
    click_count INTEGER NOT NULL DEFAULT 0 CHECK (click_count >= 0),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS protected_links (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    destination_url TEXT NOT NULL,
    thumbnail_path TEXT,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    popular INTEGER NOT NULL DEFAULT 1 CHECK (popular IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS click_records (
    id INTEGER PRIMARY KEY,
    protected_link_id INTEGER NOT NULL REFERENCES protected_links(id) ON DELETE CASCADE,
    clicked_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS click_records_link_date
    ON click_records(protected_link_id, clicked_at);
`);

function ensureColumn(table, column, definition) {
  const columns = db.pragma(`table_info(${table})`);
  if (!columns.some((entry) => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn("videos", "thumbnail_path", "TEXT");
ensureColumn("videos", "active", "INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))");
ensureColumn("videos", "popular", "INTEGER NOT NULL DEFAULT 1 CHECK (popular IN (0, 1))");
ensureColumn("videos", "click_count", "INTEGER NOT NULL DEFAULT 0 CHECK (click_count >= 0)");
ensureColumn("protected_links", "popular", "INTEGER NOT NULL DEFAULT 1 CHECK (popular IN (0, 1))");

const defaultSettings = {
  channel_name: "Your Channel Name",
  channel_handle: "@YourChannel",
  channel_description: "A home for practical ideas, creative inspiration, and tutorials made to help you make something great.",
  channel_url: "https://www.youtube.com/@YourChannel",
  contact_email: "uwatauju@gmail.com",
  profile_image: "/assets/images/profile.svg",
  channel_banner: "/assets/images/channel-banner.svg"
};
const insertSetting = db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
const seedSettings = db.transaction(() => {
  for (const [key, value] of Object.entries(defaultSettings)) insertSetting.run(key, value);
});
seedSettings();
db.prepare("UPDATE settings SET value = ? WHERE key = ? AND value = ?")
  .run(defaultSettings.contact_email, "contact_email", "hello@example.com");

module.exports = db;
