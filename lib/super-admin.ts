import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export const SUPER_ADMIN_COOKIE = "lazy_bingo_super_admin";
const SESSION_DURATION = 12 * 60 * 60 * 1000;

function getSessionSecret() {
  const username = process.env.SUPER_ADMIN_USERNAME;
  const password = process.env.SUPER_ADMIN_PASSWORD;
  if (!username || !password) throw new Error("Super-admin credentials are not configured.");
  return `${username}\0${password}`;
}

function safeEqual(candidate: string, expected: string) {
  const candidateBuffer = Buffer.from(candidate);
  const expectedBuffer = Buffer.from(expected);
  return candidateBuffer.length === expectedBuffer.length
    && timingSafeEqual(candidateBuffer, expectedBuffer);
}

export function authenticateSuperAdmin(username: string, password: string) {
  const expectedUsername = process.env.SUPER_ADMIN_USERNAME;
  const expectedPassword = process.env.SUPER_ADMIN_PASSWORD;
  if (!expectedUsername || !expectedPassword) return false;
  const usernameMatches = safeEqual(username, expectedUsername);
  const passwordMatches = safeEqual(password, expectedPassword);
  return usernameMatches && passwordMatches;
}

export function createSuperAdminSession() {
  const expiresAt = Date.now() + SESSION_DURATION;
  const payload = `${expiresAt}.${randomUUID()}`;
  const signature = createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");
  return { token: `${payload}.${signature}`, expiresAt };
}

export function isSuperAdmin(request: NextRequest) {
  const username = process.env.SUPER_ADMIN_USERNAME;
  const password = process.env.SUPER_ADMIN_PASSWORD;
  const token = request.cookies.get(SUPER_ADMIN_COOKIE)?.value;
  if (!username || !password || !token) return false;

  const [expiresAtText, nonce, signature, extra] = token.split(".");
  const expiresAt = Number(expiresAtText);
  if (!expiresAtText || !nonce || !signature || extra !== undefined || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
    return false;
  }

  const expected = createHmac("sha256", `${username}\0${password}`)
    .update(`${expiresAtText}.${nonce}`)
    .digest();
  const actual = Buffer.from(signature, "base64url");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function isSuperAdminConfigured() {
  return Boolean(process.env.SUPER_ADMIN_USERNAME && process.env.SUPER_ADMIN_PASSWORD);
}

export const SUPER_ADMIN_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};
