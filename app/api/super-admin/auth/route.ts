import { NextRequest, NextResponse } from "next/server";
import {
  authenticateSuperAdmin,
  createSuperAdminSession,
  isSuperAdmin,
  isSuperAdminConfigured,
  SUPER_ADMIN_COOKIE,
  SUPER_ADMIN_COOKIE_OPTIONS,
} from "@/lib/super-admin";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!isSuperAdmin(request)) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({ authenticated: true });
}

export async function POST(request: NextRequest) {
  if (!isSuperAdminConfigured()) {
    return NextResponse.json({ error: "Super-admin credentials are not configured." }, { status: 503 });
  }

  const body = await request.json().catch(() => null) as {
    username?: unknown;
    password?: unknown;
  } | null;
  const username = typeof body?.username === "string" ? body.username : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!authenticateSuperAdmin(username, password)) {
    return NextResponse.json({ error: "Incorrect username or password." }, { status: 401 });
  }

  const session = createSuperAdminSession();
  const response = NextResponse.json({ authenticated: true });
  response.cookies.set(SUPER_ADMIN_COOKIE, session.token, {
    ...SUPER_ADMIN_COOKIE_OPTIONS,
    expires: new Date(session.expiresAt),
  });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ authenticated: false });
  response.cookies.set(SUPER_ADMIN_COOKIE, "", {
    ...SUPER_ADMIN_COOKIE_OPTIONS,
    expires: new Date(0),
  });
  return response;
}
