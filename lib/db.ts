import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const databasePath = process.env.VERCEL
  ? "/tmp/bingo.sqlite"
  : join(process.cwd(), "data", "bingo.sqlite");

if (!process.env.VERCEL) mkdirSync(join(process.cwd(), "data"), { recursive: true });

const db = new Database(databasePath, { timeout: 30000 });
db.pragma("journal_mode = WAL");
const initialize = db.transaction(() => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS draws (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number INTEGER NOT NULL UNIQUE CHECK(number BETWEEN 1 AND 75),
      drawn_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS player_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      ticket_limit INTEGER NOT NULL CHECK(ticket_limit BETWEEN 1 AND 20),
      player_name TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      started_at TEXT,
      late_join INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      numbers TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(session_id) REFERENCES player_sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS winning_pattern (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      cells TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS room_sessions (
      token TEXT PRIMARY KEY,
      room_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY(room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS room_crew (
      room_id INTEGER PRIMARY KEY,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      FOREIGN KEY(room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS crew_sessions (
      token TEXT PRIMARY KEY,
      room_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY(room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS room_patterns (
      room_id INTEGER PRIMARY KEY,
      cells TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS room_settings (
      room_id INTEGER PRIMARY KEY,
      background_color TEXT NOT NULL,
      accent_color TEXT NOT NULL,
      FOREIGN KEY(room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bingo_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL UNIQUE,
      session_id INTEGER NOT NULL,
      room_id INTEGER,
      claimed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const drawColumns = db.prepare("PRAGMA table_info(draws)").all() as { name: string }[];
  if (!drawColumns.some(({ name }) => name === "room_id")) {
    db.exec(`
      ALTER TABLE draws RENAME TO draws_legacy;
      CREATE TABLE draws (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id INTEGER,
        number INTEGER NOT NULL CHECK(number BETWEEN 1 AND 75),
        drawn_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(room_id, number)
      );
      INSERT INTO draws (number, drawn_at)
        SELECT number, drawn_at FROM draws_legacy;
      DROP TABLE draws_legacy;
    `);
  }

  const sessionColumns = db.prepare("PRAGMA table_info(player_sessions)").all() as { name: string }[];
  if (!sessionColumns.some(({ name }) => name === "player_name")) {
    db.exec("ALTER TABLE player_sessions ADD COLUMN player_name TEXT");
  }
  if (!sessionColumns.some(({ name }) => name === "room_id")) {
    db.exec("ALTER TABLE player_sessions ADD COLUMN room_id INTEGER");
  }
  if (!sessionColumns.some(({ name }) => name === "late_join")) {
    db.exec("ALTER TABLE player_sessions ADD COLUMN late_join INTEGER NOT NULL DEFAULT 0");
  }

  const ticketColumns = db.prepare("PRAGMA table_info(tickets)").all() as { name: string }[];
  if (!ticketColumns.some(({ name }) => name === "won")) {
    db.exec("ALTER TABLE tickets ADD COLUMN won INTEGER NOT NULL DEFAULT 0");
  }
  if (!ticketColumns.some(({ name }) => name === "winning_number")) {
    db.exec("ALTER TABLE tickets ADD COLUMN winning_number INTEGER");
  }
});
initialize.immediate();

export default db;
