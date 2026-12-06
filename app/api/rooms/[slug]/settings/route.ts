import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getAuthorizedRoom, getRoomReader } from "@/lib/rooms";

export const runtime = "nodejs";

const DEFAULT_THEME = { backgroundColor: "#f7f8fb", accentColor: "#3368e8" };
const HEX_COLOR = /^#[\da-f]{6}$/i;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const access = await getRoomReader(request, slug);
  if (!access) return NextResponse.json({ error: "Room access required." }, { status: 401 });

  const settings = await db.prepare(
    "SELECT background_color, accent_color FROM room_settings WHERE room_id = ?",
  ).get(access.room.id) as { background_color: string; accent_color: string } | undefined;
  const crew = access.isAdmin
    ? await db.prepare("SELECT username FROM room_crew WHERE room_id = ?").get(access.room.id) as { username: string } | undefined
    : undefined;

  return NextResponse.json({
    ...(settings
      ? { backgroundColor: settings.background_color, accentColor: settings.accent_color }
      : DEFAULT_THEME),
    ...(access.isAdmin ? { crewUsername: crew?.username ?? "" } : {}),
  });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const room = await getAuthorizedRoom(request, slug);
  if (!room) return NextResponse.json({ error: "Room access required." }, { status: 401 });

  const body = await request.json().catch(() => null) as {
    backgroundColor?: unknown;
    accentColor?: unknown;
  } | null;
  if (
    typeof body?.backgroundColor !== "string"
    || !HEX_COLOR.test(body.backgroundColor)
    || typeof body.accentColor !== "string"
    || !HEX_COLOR.test(body.accentColor)
  ) {
    return NextResponse.json({ error: "Choose valid background and theme colors." }, { status: 400 });
  }

  await db.prepare(db.type === "mysql" ? `
    INSERT INTO room_settings (room_id, background_color, accent_color)
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE background_color = VALUES(background_color), accent_color = VALUES(accent_color)
  ` : `
    INSERT INTO room_settings (room_id, background_color, accent_color)
    VALUES (?, ?, ?)
    ON CONFLICT(room_id) DO UPDATE SET
      background_color = excluded.background_color,
      accent_color = excluded.accent_color
  `).run(room.id, body.backgroundColor, body.accentColor);

  return NextResponse.json({
    backgroundColor: body.backgroundColor,
    accentColor: body.accentColor,
  });
}
