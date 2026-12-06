import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getRoomBySlug, verifyPassword, ROOM_COOKIE } from "@/lib/rooms";

export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const room = await db.prepare(
    "SELECT id, name, slug, username, password_hash, password_salt FROM rooms WHERE slug = ?",
  ).get(slug) as
    | { id: number; name: string; slug: string; username: string; password_hash: string; password_salt: string }
    | undefined;
  if (!room) return NextResponse.json({ error: "Room not found." }, { status: 404 });

  const body = await request.json().catch(() => null) as {
    username?: unknown;
    password?: unknown;
  } | null;
  const username = typeof body?.username === "string" ? body.username : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (username !== room.username || !verifyPassword(password, room.password_hash, room.password_salt)) {
    return NextResponse.json({ error: "Incorrect username or password." }, { status: 401 });
  }

  const token = randomUUID();
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  await db.prepare("INSERT INTO room_sessions (token, room_id, expires_at) VALUES (?, ?, ?)").run(
    token,
    room.id,
    expiresAt,
  );
  const response = NextResponse.json({
    name: room.name,
    slug: room.slug,
    username: room.username,
  });
  response.cookies.set(ROOM_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    expires: new Date(expiresAt),
    path: "/",
  });
  return response;
}
