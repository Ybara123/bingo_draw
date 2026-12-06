import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { isSuperAdmin } from "@/lib/super-admin";
import type { BingoTicket } from "@/lib/tickets";

export const runtime = "nodejs";

type RoomRow = {
  id: number;
  name: string;
  slug: string;
  created_at: string;
};

type PlayerRow = {
  id: number;
  room_id: number;
  player_name: string | null;
};

type TicketRow = {
  id: number;
  session_id: number;
  numbers: string;
  won: number;
  winning_number: number | null;
};

export async function GET(request: NextRequest) {
  if (!isSuperAdmin(request)) {
    return NextResponse.json({ error: "Super-admin access required." }, { status: 401 });
  }

  const rooms = await db.prepare(
    "SELECT id, name, slug, created_at FROM rooms ORDER BY id DESC",
  ).all() as RoomRow[];
  const players = await db.prepare(
    "SELECT id, room_id, player_name FROM player_sessions WHERE room_id IS NOT NULL ORDER BY id DESC",
  ).all() as PlayerRow[];
  const tickets = await db.prepare(
    "SELECT id, session_id, numbers, won, winning_number FROM tickets ORDER BY id ASC",
  ).all() as TicketRow[];

  const ticketsBySession = new Map<number, TicketRow[]>();
  for (const ticket of tickets) {
    const sessionTickets = ticketsBySession.get(ticket.session_id) ?? [];
    sessionTickets.push(ticket);
    ticketsBySession.set(ticket.session_id, sessionTickets);
  }

  const playersByRoom = new Map<number, PlayerRow[]>();
  for (const player of players) {
    const roomPlayers = playersByRoom.get(player.room_id) ?? [];
    roomPlayers.push(player);
    playersByRoom.set(player.room_id, roomPlayers);
  }

  return NextResponse.json({
    rooms: rooms.map((room) => {
      const roomPlayers = playersByRoom.get(room.id) ?? [];
      const roomTickets = roomPlayers.reduce(
        (total, player) => total + (ticketsBySession.get(player.id)?.length ?? 0),
        0,
      );
      return {
        id: room.id,
        name: room.name,
        slug: room.slug,
        createdAt: room.created_at,
        playerCount: roomPlayers.length,
        ticketCount: roomTickets,
        players: roomPlayers.map((player) => ({
          id: player.id,
          name: player.player_name,
          tickets: (ticketsBySession.get(player.id) ?? []).map((ticket) => ({
            id: ticket.id,
            numbers: JSON.parse(ticket.numbers) as BingoTicket,
            won: Boolean(ticket.won),
            winningNumber: ticket.winning_number,
          })),
        })),
      };
    }),
  });
}
