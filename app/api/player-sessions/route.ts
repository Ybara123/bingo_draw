import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getAuthorizedRoom, getRoomReader } from "@/lib/rooms";

export const runtime = "nodejs";

type PlayerRow = {
  id: number;
  player_name: string | null;
  ticket_count: number;
  token: string | null;
};

type TicketRow = {
  id: number;
  session_id: number;
  numbers: string;
  won: number;
  winning_number: number | null;
};

type ClaimRow = {
  ticket_id: number;
};

export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("room");
  const access = slug ? await getRoomReader(request, slug) : null;
  if (slug && !access) return NextResponse.json({ error: "Room access required." }, { status: 401 });
  const roomId = access?.room.id ?? null;
  const canManagePlayers = access?.isAdmin === true;
  const players = await db.prepare(`
    SELECT s.id, ${canManagePlayers ? "s.token" : "NULL AS token"}, s.player_name, COUNT(t.id) AS ticket_count
    FROM player_sessions s
    LEFT JOIN tickets t ON t.session_id = s.id
    WHERE ${db.nullSafeEquals("s.room_id")}
    GROUP BY s.id
    ORDER BY s.id DESC
  `).all(roomId) as PlayerRow[];
  const tickets = await db.prepare(`
    SELECT id, session_id, numbers, won, winning_number
    FROM tickets
    ORDER BY id ASC
  `).all() as TicketRow[];
  const rawClaims = await db.prepare(`
    SELECT c.ticket_id
    FROM bingo_claims c
    WHERE ${db.nullSafeEquals("c.room_id")}
    ORDER BY c.id ASC
  `).all(roomId) as ClaimRow[];
  const claimRankByTicket = new Map(rawClaims.map(({ ticket_id }, index) => [ticket_id, index + 1]));
  const calledDraws = (
    await db.prepare(roomId === null
      ? "SELECT number FROM draws WHERE room_id IS NULL ORDER BY id ASC"
      : "SELECT number FROM draws WHERE room_id = ? ORDER BY id ASC").all(...(roomId === null ? [] : [roomId])) as { number: number }[]
  ).map(({ number }) => number);
  const patternRow = access
    ? await db.prepare("SELECT cells FROM room_patterns WHERE room_id = ?").get(access.room.id) as { cells: string } | undefined
    : await db.prepare("SELECT cells FROM winning_pattern WHERE id = 1").get() as { cells: string } | undefined;
  const pattern = patternRow
    ? JSON.parse(patternRow.cells) as boolean[]
    : Array.from({ length: 25 }, () => false);

  return NextResponse.json({
    players: players.map((player) => ({
      id: player.id,
      playerName: player.player_name,
      ticketCount: player.ticket_count,
      ...(canManagePlayers && player.token ? { playerToken: player.token } : {}),
      tickets: tickets
        .filter((ticket) => ticket.session_id === player.id)
        .map(({ id, numbers, won, winning_number }) => ({
          id,
          numbers: JSON.parse(numbers),
          won: Boolean(won),
          winningNumber: winning_number,
          bingoRank: claimRankByTicket.get(id) ?? null,
        })),
    })),
    calledDraws,
    pattern,
  });
}

export async function POST(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("room");
  const access = slug ? await getRoomReader(request, slug) : null;
  if (slug && !access) return NextResponse.json({ error: "Room access required." }, { status: 401 });
  const body = await request.json().catch(() => null) as { ticketLimit?: unknown } | null;
  const ticketLimit = body?.ticketLimit;

  if (!Number.isInteger(ticketLimit) || (ticketLimit as number) < 1 || (ticketLimit as number) > 20) {
    return NextResponse.json({ error: "Ticket limit must be between 1 and 20." }, { status: 400 });
  }

  const token = randomUUID();
  const roomId = access?.room.id ?? null;
  const hasStarted = await db.transaction(async (tx) => {
    await tx.lockGame(roomId);
    const started = (
      await tx.prepare(roomId === null
        ? "SELECT COUNT(*) AS count FROM draws WHERE room_id IS NULL"
        : "SELECT COUNT(*) AS count FROM draws WHERE room_id = ?").get(...(roomId === null ? [] : [roomId])) as { count: number }
    ).count > 0;
    await tx.prepare(roomId === null
      ? "INSERT INTO player_sessions (token, ticket_limit, started_at, room_id, late_join) VALUES (?, ?, ?, NULL, ?)"
      : "INSERT INTO player_sessions (token, ticket_limit, started_at, room_id, late_join) VALUES (?, ?, ?, ?, ?)").run(
      token,
      ticketLimit as number,
      started ? new Date().toISOString() : null,
      ...(roomId === null ? [] : [roomId]),
      started ? 1 : 0,
    );
    return started;
  });

  return NextResponse.json({ token, ticketLimit, lateJoin: hasStarted });
}
