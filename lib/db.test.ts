import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

test("SQLite schema, generated IDs, and transaction rollback work through the async adapter", () => {
  const directory = mkdtempSync(join(tmpdir(), "lazy-bingo-db-test-"));
  const dbModule = pathToFileURL(resolve("lib/db.ts")).href;
  const source = `
    import assert from "node:assert/strict";
    const { default: db } = await import(${JSON.stringify(dbModule)});
    const initial = await db.prepare("SELECT COUNT(*) AS count FROM rooms").get();
    assert.equal(initial.count, 0);
    assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM game_locks").get()).count, 0);
    const id = await db.prepare(
      "INSERT INTO rooms (name, slug, username, password_hash, password_salt) VALUES (?, ?, ?, ?, ?)"
    ).insert("Test", "test-room", "admin", "hash", "salt");
    assert.equal(typeof id, "number");
    await assert.rejects(db.transaction(async (tx) => {
      await tx.lockGame(null);
      await tx.prepare("DELETE FROM rooms WHERE id = ?").run(id);
      throw new Error("rollback check");
    }), /rollback check/);
    assert.equal((await db.prepare("SELECT id FROM rooms WHERE slug = ?").get("test-room")).id, id);
    const nullRoom = await db.prepare(
      \`SELECT id FROM draws WHERE \${db.nullSafeEquals("room_id")}\`
    ).get(null);
    assert.equal(nullRoom, undefined);
  `;

  try {
    const result = spawnSync(process.execPath, [
      "--experimental-strip-types",
      "--input-type=module",
      "-e",
      source,
    ], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        DB_TYPE: "sqlite",
        SQLITE_PATH: join(directory, "test.sqlite"),
      },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
