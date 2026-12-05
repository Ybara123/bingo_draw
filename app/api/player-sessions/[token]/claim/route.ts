import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";

export const runtime = "nodejs";

type ClaimRow = {
  id: number;
};

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const body = await request.json().catch(() => null) as { ticketId?: unknown } | null;
  const ticketId = body?.ticketId;
  if (typeof ticketId !== "number" || !Number.isInteger(ticketId) || ticketId < 1) {
    return NextResponse.json({ error: "Choose a valid ticket." }, { status: 400 });
  }

  const ticket = db.prepare(`
    SELECT t.id, t.won, s.id AS session_id, s.room_id
    FROM tickets t
    JOIN player_sessions s ON s.id = t.session_id
    WHERE s.token = ? AND t.id = ?
  `).get(token, ticketId) as
    | { id: number; won: number; session_id: number; room_id: number | null }
    | undefined;
  if (!ticket) return NextResponse.json({ error: "Ticket not found." }, { status: 404 });
  if (!ticket.won) return NextResponse.json({ error: "This ticket has not won yet." }, { status: 409 });

  const claimId = db.transaction(() => {
    db.prepare(`
      INSERT OR IGNORE INTO bingo_claims (ticket_id, session_id, room_id)
      VALUES (?, ?, ?)
    `).run(ticket.id, ticket.session_id, ticket.room_id);
    return (db.prepare("SELECT id FROM bingo_claims WHERE ticket_id = ?").get(ticket.id) as ClaimRow).id;
  })();
  const rank = (
    db.prepare("SELECT COUNT(*) AS rank FROM bingo_claims WHERE room_id IS ? AND id <= ?")
      .get(ticket.room_id, claimId) as { rank: number }
  ).rank;

  return NextResponse.json({ rank, claimed: true });
}
