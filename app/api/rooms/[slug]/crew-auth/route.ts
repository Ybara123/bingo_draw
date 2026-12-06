import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { CREW_COOKIE, getAuthorizedCrewRoom, verifyPassword } from "@/lib/rooms";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const room = await getAuthorizedCrewRoom(request, slug);
  if (!room) return NextResponse.json({ error: "Crew access required." }, { status: 401 });
  return NextResponse.json({ name: room.name });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const room = await db.prepare("SELECT id, name FROM rooms WHERE slug = ?").get(slug) as
    | { id: number; name: string }
    | undefined;
  if (!room) return NextResponse.json({ error: "Room not found." }, { status: 404 });

  const body = await request.json().catch(() => null) as {
    username?: unknown;
    password?: unknown;
  } | null;
  const username = typeof body?.username === "string" ? body.username : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const crew = await db.prepare(
    "SELECT username, password_hash, password_salt FROM room_crew WHERE room_id = ?",
  ).get(room.id) as { username: string; password_hash: string; password_salt: string } | undefined;
  if (!crew || username !== crew.username || !verifyPassword(password, crew.password_hash, crew.password_salt)) {
    return NextResponse.json({ error: "Incorrect crew username or password." }, { status: 401 });
  }

  const token = randomUUID();
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  await db.prepare("INSERT INTO crew_sessions (token, room_id, expires_at) VALUES (?, ?, ?)").run(
    token,
    room.id,
    expiresAt,
  );
  const response = NextResponse.json({ name: room.name });
  response.cookies.set(CREW_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    expires: new Date(expiresAt),
    path: "/",
  });
  return response;
}
