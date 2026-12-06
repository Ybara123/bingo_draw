import { NextRequest, NextResponse } from "next/server";
import { BINGO_NUMBERS } from "@/lib/bingo";
import { drawNumber } from "@/lib/draw";
import db from "@/lib/db";
import { ticketMatchesPattern, type BingoTicket } from "@/lib/tickets";
import { getAuthorizedRoom, getRoomReader, verifyPassword } from "@/lib/rooms";

export const runtime = "nodejs";

async function scopedRoom(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("room");
  if (!slug) return { roomId: null as number | null, error: null };
  const room = await getAuthorizedRoom(request, slug);
  return room
    ? { roomId: room.id, error: null }
    : { roomId: null as number | null, error: NextResponse.json({ error: "Room access required." }, { status: 401 }) };
}

export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("room");
  const access = slug ? await getRoomReader(request, slug) : null;
  if (slug && !access) return NextResponse.json({ error: "Room access required." }, { status: 401 });
  const roomId = access?.room.id ?? null;
  const draws = (
    await db.prepare(roomId === null
      ? "SELECT number FROM draws WHERE room_id IS NULL ORDER BY id ASC"
      : "SELECT number FROM draws WHERE room_id = ? ORDER BY id ASC").all(...(roomId === null ? [] : [roomId])) as {
      number: number;
    }[]
  ).map(({ number }) => number);

  return NextResponse.json({
    draws,
    remaining: BINGO_NUMBERS.length - draws.length,
  });
}

export async function POST(request: NextRequest) {
  const { roomId, error } = await scopedRoom(request);
  if (error) return error;
  const result = await db.transaction(async (tx) => {
    await tx.lockGame(roomId);
    const called = new Set(
      (
        await tx.prepare(roomId === null
          ? "SELECT number FROM draws WHERE room_id IS NULL"
          : "SELECT number FROM draws WHERE room_id = ?").all(...(roomId === null ? [] : [roomId])) as {
          number: number;
        }[]
      ).map(({ number }) => number),
    );
    const remaining = BINGO_NUMBERS.filter((value) => !called.has(value));
    const next = drawNumber(remaining);

    if (next !== null) {
      await tx.prepare(roomId === null
        ? "INSERT INTO draws (number, room_id) VALUES (?, NULL)"
        : "INSERT INTO draws (number, room_id) VALUES (?, ?)").run(next, ...(roomId === null ? [] : [roomId]));
      await tx.prepare(roomId === null
        ? "UPDATE player_sessions SET started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE room_id IS NULL"
        : "UPDATE player_sessions SET started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE room_id = ?").run(...(roomId === null ? [] : [roomId]));

      const patternRow = roomId === null
        ? await tx.prepare("SELECT cells FROM winning_pattern WHERE id = 1").get() as { cells: string } | undefined
        : await tx.prepare("SELECT cells FROM room_patterns WHERE room_id = ?").get(roomId) as { cells: string } | undefined;
      const pattern = patternRow
        ? JSON.parse(patternRow.cells) as boolean[]
        : Array.from({ length: 25 }, () => false);
      const calledAfterDraw = new Set([
        ...Array.from(called),
        next,
      ]);
      const tickets = await tx.prepare(roomId === null
        ? "SELECT t.id, t.numbers FROM tickets t JOIN player_sessions s ON s.id = t.session_id WHERE s.room_id IS NULL"
        : "SELECT t.id, t.numbers FROM tickets t JOIN player_sessions s ON s.id = t.session_id WHERE s.room_id = ?").all(...(roomId === null ? [] : [roomId])) as {
        id: number;
        numbers: string;
      }[];
      for (const ticket of tickets) {
        const numbers = JSON.parse(ticket.numbers) as BingoTicket;
        if (ticketMatchesPattern(numbers, pattern, calledAfterDraw)) {
          await tx.prepare(
            "UPDATE tickets SET won = 1, winning_number = ? WHERE id = ? AND won = 0",
          ).run(next, ticket.id);
        }
      }
    }
    return {
      number: next,
      remaining: BINGO_NUMBERS.length - called.size - (next === null ? 0 : 1),
    };
  });

  if (result.number === null) {
    return NextResponse.json({ error: "All 75 numbers have been drawn." }, { status: 409 });
  }

  return NextResponse.json(result);
}

export async function DELETE(request: NextRequest) {
  const { roomId, error } = await scopedRoom(request);
  if (error) return error;
  if (roomId !== null) {
    const body = await request.json().catch(() => null) as { password?: unknown } | null;
    const password = typeof body?.password === "string" ? body.password : "";
    const credentials = await db.prepare(
      "SELECT password_hash, password_salt FROM rooms WHERE id = ?",
    ).get(roomId) as { password_hash: string; password_salt: string } | undefined;
    if (!credentials || !password) {
      return NextResponse.json({ error: "Enter the room password to clear the game." }, { status: 400 });
    }
    if (!verifyPassword(password, credentials.password_hash, credentials.password_salt)) {
      return NextResponse.json({ error: "Incorrect room password." }, { status: 401 });
    }
  }

  await db.transaction(async (tx) => {
    await tx.lockGame(roomId);
    await tx.prepare(roomId === null
      ? "DELETE FROM draws WHERE room_id IS NULL"
      : "DELETE FROM draws WHERE room_id = ?").run(...(roomId === null ? [] : [roomId]));
    await tx.prepare(roomId === null
      ? "UPDATE player_sessions SET started_at = NULL, late_join = 0 WHERE room_id IS NULL"
      : "UPDATE player_sessions SET started_at = NULL, late_join = 0 WHERE room_id = ?").run(...(roomId === null ? [] : [roomId]));
    await tx.prepare(roomId === null
      ? "UPDATE tickets SET won = 0, winning_number = NULL WHERE session_id IN (SELECT id FROM player_sessions WHERE room_id IS NULL)"
      : "UPDATE tickets SET won = 0, winning_number = NULL WHERE session_id IN (SELECT id FROM player_sessions WHERE room_id = ?)").run(...(roomId === null ? [] : [roomId]));
    await tx.prepare(roomId === null
      ? "DELETE FROM bingo_claims WHERE room_id IS NULL"
      : "DELETE FROM bingo_claims WHERE room_id = ?").run(...(roomId === null ? [] : [roomId]));
  });
  return NextResponse.json({ ok: true });
}
