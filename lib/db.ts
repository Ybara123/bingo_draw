import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const databasePath = process.env.VERCEL
  ? join(tmpdir(), "bingo.sqlite")
  : join(process.cwd(), "data", "bingo.sqlite");

if (!process.env.VERCEL) mkdirSync(join(process.cwd(), "data"), { recursive: true });

const db = new Database(databasePath);
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS draws (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number INTEGER NOT NULL UNIQUE CHECK(number BETWEEN 1 AND 75),
    drawn_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

export default db;
