import { NextRequest, NextResponse } from "next/server";
import { getAuthorizedRoom } from "@/lib/rooms";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const room = await getAuthorizedRoom(request, slug);
  if (!room) return NextResponse.json({ error: "Room access required." }, { status: 401 });
  return NextResponse.json(room);
}
