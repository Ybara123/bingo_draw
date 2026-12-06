import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getAuthorizedRoom, getRoomReader } from "@/lib/rooms";

export const runtime = "nodejs";

type ClaimRow = {
  id: number;
  ticket_id: number;
  player_name: string | null;
  ticket_number: number;
};

export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("room");
  const access = slug ? await getRoomReader(request, slug) : null;
  if (slug && !access) return NextResponse.json({ error: "Room access required." }, { status: 401 });

  const claims = await db.prepare(`
    SELECT c.id, c.ticket_id, s.player_name,
      (SELECT COUNT(*) FROM tickets prior
       WHERE prior.session_id = c.session_id AND prior.id <= c.ticket_id) AS ticket_number
    FROM bingo_claims c
    JOIN player_sessions s ON s.id = c.session_id
    WHERE ${db.nullSafeEquals("c.room_id")}
    ORDER BY c.id ASC
  `).all(access?.room.id ?? null) as ClaimRow[];

  return NextResponse.json({
    claims: claims.map((claim, index) => ({
      claimId: claim.id,
      rank: index + 1,
      ticketId: claim.ticket_id,
      playerName: claim.player_name || "Name not set",
      ticketNumber: claim.ticket_number,
    })),
  });
}
