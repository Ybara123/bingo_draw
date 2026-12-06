import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { hashPassword, ROOM_COOKIE } from "@/lib/rooms";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as {
    name?: unknown;
    username?: unknown;
    password?: unknown;
  } | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!name || name.length > 60) {
    return NextResponse.json({ error: "Enter a room name up to 60 characters." }, { status: 400 });
  }
  if (!username || username.length > 40) {
    return NextResponse.json({ error: "Enter a username up to 40 characters." }, { status: 400 });
  }
  if (password.length < 6 || password.length > 100) {
    return NextResponse.json({ error: "Password must be 6 to 100 characters." }, { status: 400 });
  }

  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "bingo";
  const { hash, salt } = hashPassword(password);
  const token = randomUUID();
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  const { slug, roomId } = await db.transaction(async (tx) => {
    let slug = `${base}-${randomBytes(3).toString("hex")}`;
    while (await tx.prepare("SELECT 1 FROM rooms WHERE slug = ?").get(slug)) {
      slug = `${base}-${randomBytes(3).toString("hex")}`;
    }

    const roomId = await tx.prepare(
      "INSERT INTO rooms (name, slug, username, password_hash, password_salt) VALUES (?, ?, ?, ?, ?)",
    ).insert(name, slug, username, hash, salt);
    await tx.prepare("INSERT INTO room_sessions (token, room_id, expires_at) VALUES (?, ?, ?)").run(
      token,
      roomId,
      expiresAt,
    );
    return { slug, roomId };
  });

  const response = NextResponse.json({ slug, name, username });
  response.cookies.set(ROOM_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    expires: new Date(expiresAt),
    path: "/",
  });
  return response;
}
