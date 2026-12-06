import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { isSuperAdmin } from "@/lib/super-admin";

export const runtime = "nodejs";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  if (!isSuperAdmin(request)) {
    return NextResponse.json({ error: "Super-admin access required." }, { status: 401 });
  }

  const { slug } = await params;
  const body = await request.json().catch(() => null) as { confirmSlug?: unknown } | null;
  if (body?.confirmSlug !== slug) {
    return NextResponse.json({ error: "Type the room slug to confirm deletion." }, { status: 400 });
  }

  const room = await db.prepare("SELECT id FROM rooms WHERE slug = ?").get(slug) as { id: number } | undefined;
  if (!room) return NextResponse.json({ error: "Room not found." }, { status: 404 });

  await db.transaction(async (tx) => {
    await tx.lockGame(room.id);
    await tx.prepare(`
      DELETE FROM bingo_claims
      WHERE room_id = ?
         OR session_id IN (SELECT id FROM player_sessions WHERE room_id = ?)
    `).run(room.id, room.id);
    await tx.prepare("DELETE FROM tickets WHERE session_id IN (SELECT id FROM player_sessions WHERE room_id = ?)").run(room.id);
    await tx.prepare("DELETE FROM player_sessions WHERE room_id = ?").run(room.id);
    await tx.prepare("DELETE FROM draws WHERE room_id = ?").run(room.id);
    await tx.prepare("DELETE FROM room_sessions WHERE room_id = ?").run(room.id);
    await tx.prepare("DELETE FROM crew_sessions WHERE room_id = ?").run(room.id);
    await tx.prepare("DELETE FROM game_locks WHERE room_id = ?").run(room.id);
    await tx.prepare("DELETE FROM room_crew WHERE room_id = ?").run(room.id);
    await tx.prepare("DELETE FROM room_patterns WHERE room_id = ?").run(room.id);
    await tx.prepare("DELETE FROM room_settings WHERE room_id = ?").run(room.id);
    await tx.prepare("DELETE FROM rooms WHERE id = ?").run(room.id);
  });

  return NextResponse.json({ ok: true });
}
