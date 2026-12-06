import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getAuthorizedRoom, getRoomReader } from "@/lib/rooms";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("room");
  const access = slug ? await getRoomReader(request, slug) : null;
  if (slug && !access) return NextResponse.json({ error: "Room access required." }, { status: 401 });
  const row = access
    ? await db.prepare("SELECT cells FROM room_patterns WHERE room_id = ?").get(access.room.id) as { cells: string } | undefined
    : await db.prepare("SELECT cells FROM winning_pattern WHERE id = 1").get() as { cells: string } | undefined;
  return NextResponse.json({
    pattern: row
      ? JSON.parse(row.cells) as boolean[]
      : Array.from({ length: 25 }, () => false),
  });
}

export async function PUT(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("room");
  const room = slug ? await getAuthorizedRoom(request, slug) : null;
  if (slug && !room) return NextResponse.json({ error: "Room access required." }, { status: 401 });
  const body = await request.json().catch(() => null) as { pattern?: unknown } | null;
  if (
    !Array.isArray(body?.pattern)
    || body.pattern.length !== 25
    || !body.pattern.every((cell) => typeof cell === "boolean")
  ) {
    return NextResponse.json({ error: "Pattern must contain 25 boolean values." }, { status: 400 });
  }

  const hasDraws = await db.transaction(async (tx) => {
    await tx.lockGame(room?.id ?? null);
    const draws = (
      room
        ? await tx.prepare("SELECT COUNT(*) AS count FROM draws WHERE room_id = ?").get(room.id)
        : await tx.prepare("SELECT COUNT(*) AS count FROM draws WHERE room_id IS NULL").get()
    ) as { count: number };
    if (draws.count > 0) return true;

    if (room) {
      await tx.prepare(db.type === "mysql" ? `
        INSERT INTO room_patterns (room_id, cells, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON DUPLICATE KEY UPDATE cells = VALUES(cells), updated_at = CURRENT_TIMESTAMP
      ` : `
        INSERT INTO room_patterns (room_id, cells, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(room_id) DO UPDATE SET cells = excluded.cells, updated_at = CURRENT_TIMESTAMP
      `).run(room.id, JSON.stringify(body.pattern));
      await tx.prepare("UPDATE tickets SET won = 0, winning_number = NULL WHERE session_id IN (SELECT id FROM player_sessions WHERE room_id = ?)").run(room.id);
      await tx.prepare("DELETE FROM bingo_claims WHERE room_id = ?").run(room.id);
    } else {
      await tx.prepare(db.type === "mysql" ? `
        INSERT INTO winning_pattern (id, cells, updated_at)
        VALUES (1, ?, CURRENT_TIMESTAMP)
        ON DUPLICATE KEY UPDATE cells = VALUES(cells), updated_at = CURRENT_TIMESTAMP
      ` : `
        INSERT INTO winning_pattern (id, cells, updated_at)
        VALUES (1, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET cells = excluded.cells, updated_at = CURRENT_TIMESTAMP
      `).run(JSON.stringify(body.pattern));
      await tx.prepare("UPDATE tickets SET won = 0, winning_number = NULL WHERE session_id IN (SELECT id FROM player_sessions WHERE room_id IS NULL)").run();
      await tx.prepare("DELETE FROM bingo_claims WHERE room_id IS NULL").run();
    }
    return false;
  });
  if (hasDraws) {
    return NextResponse.json({ error: "Clear the current game before changing the winning pattern." }, { status: 409 });
  }

  if (room) {
    await db.transaction(async (tx) => {
      await tx.prepare(db.type === "mysql" ? `
        INSERT INTO room_patterns (room_id, cells, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON DUPLICATE KEY UPDATE cells = VALUES(cells), updated_at = CURRENT_TIMESTAMP
      ` : `
        INSERT INTO room_patterns (room_id, cells, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(room_id) DO UPDATE SET cells = excluded.cells, updated_at = CURRENT_TIMESTAMP
      `).run(room.id, JSON.stringify(body.pattern));
      await tx.prepare("UPDATE tickets SET won = 0, winning_number = NULL WHERE session_id IN (SELECT id FROM player_sessions WHERE room_id = ?)").run(room.id);
      await tx.prepare("DELETE FROM bingo_claims WHERE room_id = ?").run(room.id);
    });
  } else {
    await db.transaction(async (tx) => {
      await tx.prepare(db.type === "mysql" ? `
        INSERT INTO winning_pattern (id, cells, updated_at)
        VALUES (1, ?, CURRENT_TIMESTAMP)
        ON DUPLICATE KEY UPDATE cells = VALUES(cells), updated_at = CURRENT_TIMESTAMP
      ` : `
        INSERT INTO winning_pattern (id, cells, updated_at)
        VALUES (1, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET cells = excluded.cells, updated_at = CURRENT_TIMESTAMP
      `).run(JSON.stringify(body.pattern));
      await tx.prepare("UPDATE tickets SET won = 0, winning_number = NULL WHERE session_id IN (SELECT id FROM player_sessions WHERE room_id IS NULL)").run();
      await tx.prepare("DELETE FROM bingo_claims WHERE room_id IS NULL").run();
    });
  }
  return NextResponse.json({ ok: true });
}
