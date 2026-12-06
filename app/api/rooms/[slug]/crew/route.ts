import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getAuthorizedRoom, hashPassword } from "@/lib/rooms";

export const runtime = "nodejs";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const room = await getAuthorizedRoom(request, slug);
  if (!room) return NextResponse.json({ error: "Room admin access required." }, { status: 401 });

  const body = await request.json().catch(() => null) as {
    username?: unknown;
    password?: unknown;
  } | null;
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!username || username.length > 40) {
    return NextResponse.json({ error: "Enter a crew username up to 40 characters." }, { status: 400 });
  }
  if (password.length < 6 || password.length > 100) {
    return NextResponse.json({ error: "Crew password must be 6 to 100 characters." }, { status: 400 });
  }

  const { hash, salt } = hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.prepare(`
      INSERT INTO room_crew (room_id, username, password_hash, password_salt)
      VALUES (?, ?, ?, ?)
      ${db.type === "mysql"
        ? "ON DUPLICATE KEY UPDATE username = VALUES(username), password_hash = VALUES(password_hash), password_salt = VALUES(password_salt)"
        : "ON CONFLICT(room_id) DO UPDATE SET username = excluded.username, password_hash = excluded.password_hash, password_salt = excluded.password_salt"}
    `).run(room.id, username, hash, salt);
    await tx.prepare("DELETE FROM crew_sessions WHERE room_id = ?").run(room.id);
  });

  return NextResponse.json({ username });
}
