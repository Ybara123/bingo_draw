import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { randomTicket, validateTicket, type BingoTicket } from "@/lib/tickets";

export const runtime = "nodejs";

type SessionRow = {
  id: number;
  token: string;
  ticket_limit: number;
  player_name: string | null;
  started_at: string | null;
  late_join: number;
  room_id: number | null;
  room_slug: string | null;
};

type TicketRow = {
  id: number;
  numbers: string;
  won: number;
  winning_number: number | null;
  bingo_rank: number | null;
};

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const session = await db.prepare(
    `SELECT s.id, s.token, s.ticket_limit, s.player_name, s.started_at, s.late_join, s.room_id, r.slug AS room_slug
     FROM player_sessions s LEFT JOIN rooms r ON r.id = s.room_id WHERE s.token = ?`,
  ).get(token) as SessionRow | undefined;

  if (!session) return NextResponse.json({ error: "Player link not found." }, { status: 404 });

  const nullSafeOperator = db.type === "mysql"
    ? "<=>"
    : db.type === "supabase"
      ? "IS NOT DISTINCT FROM"
      : "IS";
  const tickets = (
    await db.prepare(
      `SELECT t.id, t.numbers, t.won, t.winning_number,
        (SELECT COUNT(*) FROM bingo_claims c
         WHERE c.room_id ${nullSafeOperator} (SELECT room_id FROM player_sessions WHERE id = t.session_id)
           AND c.id <= (SELECT claimed.id FROM bingo_claims claimed WHERE claimed.ticket_id = t.id)
        ) AS bingo_rank
       FROM tickets t WHERE t.session_id = ? ORDER BY t.id ASC`,
    ).all(session.id) as TicketRow[]
  ).map(({ id, numbers, won, winning_number, bingo_rank }) => ({
    id,
    numbers: JSON.parse(numbers) as BingoTicket,
    won: Boolean(won),
    winningNumber: winning_number,
    bingoRank: bingo_rank,
  }));

  const calledDraws = (
    await db.prepare(session.room_id === null
      ? "SELECT number FROM draws WHERE room_id IS NULL ORDER BY id ASC"
      : "SELECT number FROM draws WHERE room_id = ? ORDER BY id ASC").all(...(session.room_id === null ? [] : [session.room_id])) as { number: number }[]
  ).map(({ number }) => number);
  const patternRow = session.room_id === null
    ? await db.prepare("SELECT cells FROM winning_pattern WHERE id = 1").get() as { cells: string } | undefined
    : await db.prepare("SELECT cells FROM room_patterns WHERE room_id = ?").get(session.room_id) as { cells: string } | undefined;
  const pattern = patternRow
    ? JSON.parse(patternRow.cells) as boolean[]
    : Array.from({ length: 25 }, () => false);
  const themeRow = session.room_id === null
    ? undefined
    : await db.prepare("SELECT background_color, accent_color FROM room_settings WHERE room_id = ?").get(session.room_id) as
      | { background_color: string; accent_color: string }
      | undefined;

  return NextResponse.json({
    ticketLimit: session.ticket_limit,
    playerName: session.player_name,
    roomSlug: session.room_slug,
    locked: Boolean(session.started_at),
    lateJoin: Boolean(session.late_join),
    tickets,
    calledDraws,
    pattern,
    theme: {
      backgroundColor: themeRow?.background_color ?? "#f7f8fb",
      accentColor: themeRow?.accent_color ?? "#3368e8",
    },
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const session = await db.prepare(
    "SELECT id, room_id, player_name, started_at, late_join FROM player_sessions WHERE token = ?",
  ).get(token) as { id: number; room_id: number | null; player_name: string | null; started_at: string | null; late_join: number } | undefined;

  if (!session) return NextResponse.json({ error: "Player link not found." }, { status: 404 });
  if (session.started_at && !session.late_join) return NextResponse.json({ error: "The game has started; player details are locked." }, { status: 409 });

  const count = (
    await db.prepare("SELECT COUNT(*) AS count FROM tickets WHERE session_id = ?").get(session.id) as { count: number }
  ).count;
  if (count > 0) return NextResponse.json({ error: "Player name cannot be changed after creating a ticket." }, { status: 409 });

  const body = await request.json().catch(() => null) as { name?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 40) {
    return NextResponse.json({ error: "Enter a player name up to 40 characters." }, { status: 400 });
  }

  const updateError = await db.transaction(async (tx) => {
    await tx.lockGame(session.room_id);
    const current = await tx.prepare(
      "SELECT started_at, late_join FROM player_sessions WHERE id = ?",
    ).get(session.id) as { started_at: string | null; late_join: number } | undefined;
    if (!current) return "Player link not found.";
    if (current.started_at && !current.late_join) return "The game has started; player details are locked.";
    const currentTicketCount = (
      await tx.prepare("SELECT COUNT(*) AS count FROM tickets WHERE session_id = ?").get(session.id) as { count: number }
    ).count;
    if (currentTicketCount > 0) return "Player name cannot be changed after creating a ticket.";
    await tx.prepare("UPDATE player_sessions SET player_name = ? WHERE id = ?").run(name, session.id);
    return null;
  });
  if (updateError) {
    return NextResponse.json(
      { error: updateError },
      { status: updateError === "Player link not found." ? 404 : 409 },
    );
  }
  return NextResponse.json({ playerName: name });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const session = await db.prepare(
    "SELECT id, token, ticket_limit, player_name, started_at, late_join, room_id FROM player_sessions WHERE token = ?",
  ).get(token) as SessionRow | undefined;

  if (!session) return NextResponse.json({ error: "Player link not found." }, { status: 404 });
  if (session.started_at && !session.late_join) {
    return NextResponse.json({ error: "Tickets are locked because the game has started." }, { status: 409 });
  }
  if (!session.player_name) return NextResponse.json({ error: "Set your player name before creating tickets." }, { status: 409 });

  const count = (
    await db.prepare("SELECT COUNT(*) AS count FROM tickets WHERE session_id = ?").get(session.id) as { count: number }
  ).count;
  if (count >= session.ticket_limit) {
    return NextResponse.json({ error: "This player has reached the ticket limit." }, { status: 409 });
  }

  const body = await request.json().catch(() => null) as { mode?: unknown; ticket?: unknown } | null;
  if (session.started_at && body?.mode !== "random") {
    return NextResponse.json({ error: "The game is in progress; only random tickets are allowed for late joiners." }, { status: 409 });
  }
  let ticket: BingoTicket;

  if (body?.mode === "random") {
    ticket = randomTicket();
  } else if (body?.mode === "manual" && validateTicket(body.ticket)) {
    ticket = body.ticket;
  } else {
    return NextResponse.json({ error: "Choose random tickets or provide a valid manual ticket." }, { status: 400 });
  }

  const result = await db.transaction(async (tx) => {
    await tx.lockGame(session.room_id);
    const current = await tx.prepare(
      "SELECT ticket_limit, player_name, started_at, late_join FROM player_sessions WHERE id = ?",
    ).get(session.id) as {
      ticket_limit: number;
      player_name: string | null;
      started_at: string | null;
      late_join: number;
    } | undefined;
    if (!current) return { error: "Player link not found.", status: 404 };
    if (current.started_at && !current.late_join) {
      return { error: "Tickets are locked because the game has started.", status: 409 };
    }
    if (!current.player_name) return { error: "Set your player name before creating tickets.", status: 409 };
    if (current.started_at && body?.mode !== "random") {
      return { error: "The game is in progress; only random tickets are allowed for late joiners.", status: 409 };
    }
    const currentCount = (
      await tx.prepare("SELECT COUNT(*) AS count FROM tickets WHERE session_id = ?").get(session.id) as { count: number }
    ).count;
    if (currentCount >= current.ticket_limit) {
      return { error: "This player has reached the ticket limit.", status: 409 };
    }
    const ticketId = await tx.prepare("INSERT INTO tickets (session_id, numbers) VALUES (?, ?)").insert(
      session.id,
      JSON.stringify(ticket),
    );
    return { ticketId };
  });
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ticket: { id: result.ticketId, numbers: ticket } }, { status: 201 });
}
