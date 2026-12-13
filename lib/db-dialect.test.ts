import assert from "node:assert/strict";
import test from "node:test";
import { ignoreConflict, nullSafeEquals, toPostgresPlaceholders } from "./db-dialect.ts";

test("converts positional SQL parameters while preserving quoted question marks", () => {
  assert.equal(
    toPostgresPlaceholders("SELECT '?' AS literal, name FROM rooms WHERE id = ? AND slug = ?", 2),
    "SELECT '?' AS literal, name FROM rooms WHERE id = $1 AND slug = $2",
  );
  assert.throws(() => toPostgresPlaceholders("SELECT ?", 0), /received 0 values/);
});

test("uses each backend's null-safe equality operator", () => {
  assert.equal(nullSafeEquals("sqlite", "room_id"), "room_id IS ?");
  assert.equal(nullSafeEquals("supabase", "room_id"), "room_id IS NOT DISTINCT FROM ?");
  assert.equal(nullSafeEquals("mysql", "room_id"), "room_id <=> ?");
  assert.throws(() => nullSafeEquals("mysql", "room_id; DROP TABLE rooms"), /Invalid database column/);
});

test("generates conflict-ignore syntax for each backend", () => {
  const insert = "INSERT INTO bingo_claims (ticket_id) VALUES (?)";
  assert.equal(ignoreConflict("sqlite", insert), "INSERT OR IGNORE INTO bingo_claims (ticket_id) VALUES (?)");
  assert.equal(ignoreConflict("supabase", insert), `${insert} ON CONFLICT DO NOTHING`);
  assert.equal(ignoreConflict("mysql", insert), "INSERT IGNORE INTO bingo_claims (ticket_id) VALUES (?)");
  const multilineInsert = "\n      INSERT INTO bingo_claims (ticket_id) VALUES (?)\n    ";
  assert.equal(
    ignoreConflict("sqlite", multilineInsert),
    "\n      INSERT OR IGNORE INTO bingo_claims (ticket_id) VALUES (?)\n    ",
  );
  assert.equal(
    ignoreConflict("supabase", multilineInsert),
    `${multilineInsert} ON CONFLICT DO NOTHING`,
  );
  assert.equal(
    ignoreConflict("mysql", multilineInsert),
    "\n      INSERT IGNORE INTO bingo_claims (ticket_id) VALUES (?)\n    ",
  );
  assert.throws(() => ignoreConflict("mysql", "DELETE FROM bingo_claims"), /requires an INSERT/);
});
