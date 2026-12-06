import { randomBytes, pbkdf2Sync, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import db from "@/lib/db";

export const ROOM_COOKIE = "lazy_bingo_room";
export const CREW_COOKIE = "lazy_bingo_crew";

export type RoomRow = {
  id: number;
  name: string;
  slug: string;
  username: string;
};

export function hashPassword(password: string, salt = randomBytes(16).toString("hex")) {
  const hash = pbkdf2Sync(password, salt, 100000, 64, "sha512").toString("hex");
  return { hash, salt };
}

export function verifyPassword(password: string, hash: string, salt: string) {
  const candidate = pbkdf2Sync(password, salt, 100000, 64, "sha512");
  const stored = Buffer.from(hash, "hex");
  return stored.length === candidate.length && timingSafeEqual(stored, candidate);
}

export async function getRoomBySlug(slug: string) {
  return await db.prepare("SELECT id, name, slug, username FROM rooms WHERE slug = ?").get(slug) as
    | RoomRow
    | undefined;
}

export async function getAuthorizedRoom(request: NextRequest, slug: string) {
  const room = await getRoomBySlug(slug);
  if (!room) return null;

  const token = request.cookies.get(ROOM_COOKIE)?.value;
  if (!token) return null;

  const session = await db.prepare(
    "SELECT room_id, expires_at FROM room_sessions WHERE token = ?",
  ).get(token) as { room_id: number; expires_at: string } | undefined;
  if (!session || session.room_id !== room.id || new Date(session.expires_at).getTime() <= Date.now()) {
    return null;
  }
  return room;
}

export async function getAuthorizedCrewRoom(request: NextRequest, slug: string) {
  const room = await getRoomBySlug(slug);
  if (!room) return null;

  const token = request.cookies.get(CREW_COOKIE)?.value;
  if (!token) return null;

  const session = await db.prepare(
    "SELECT room_id, expires_at FROM crew_sessions WHERE token = ?",
  ).get(token) as { room_id: number; expires_at: string } | undefined;
  if (!session || session.room_id !== room.id || new Date(session.expires_at).getTime() <= Date.now()) {
    return null;
  }
  return room;
}

export async function getRoomReader(request: NextRequest, slug: string) {
  const adminRoom = await getAuthorizedRoom(request, slug);
  if (adminRoom) return { room: adminRoom, isAdmin: true };
  const crewRoom = await getAuthorizedCrewRoom(request, slug);
  return crewRoom ? { room: crewRoom, isAdmin: false } : null;
}
