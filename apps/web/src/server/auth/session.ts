import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { User } from "@/generated/prisma/client";
import { prisma } from "../db";
import { env } from "../env";

export const SESSION_COOKIE = "speaklyt_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_REFRESH_AFTER_MS = 60 * 60 * 1000;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export interface SessionMeta {
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface CreatedSession {
  token: string;
  sessionId: string;
  expiresAt: Date;
}

export async function createSession(userId: string, meta: SessionMeta = {}): Promise<CreatedSession> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const session = await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt,
      userAgent: meta.userAgent?.slice(0, 512) ?? null,
      ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
    },
  });
  return { token, sessionId: session.id, expiresAt };
}

export interface ValidatedSession {
  sessionId: string;
  user: User;
  expiresAt: Date;
  /** True when the expiry was slid forward and the cookie should be re-set. */
  refreshed: boolean;
}

/**
 * Looks up a session by raw token. Expired sessions are deleted. When `slide`
 * is true and the session was last used > 1 h ago, extends it by 30 days.
 */
export async function validateSessionToken(
  token: string | null | undefined,
  { slide = true }: { slide?: boolean } = {},
): Promise<ValidatedSession | null> {
  if (!token || token.length > 128) return null;
  const session = await prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!session) return null;
  const now = Date.now();
  if (session.expiresAt.getTime() <= now) {
    await prisma.session.deleteMany({ where: { id: session.id } });
    return null;
  }
  if (slide && now - session.lastUsedAt.getTime() > SESSION_REFRESH_AFTER_MS) {
    const expiresAt = new Date(now + SESSION_TTL_MS);
    await prisma.session.updateMany({ where: { id: session.id }, data: { lastUsedAt: new Date(now), expiresAt } });
    return { sessionId: session.id, user: session.user, expiresAt, refreshed: true };
  }
  return { sessionId: session.id, user: session.user, expiresAt: session.expiresAt, refreshed: false };
}

export async function destroySession(sessionId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { id: sessionId } });
}

export async function destroySessionByToken(token: string | null | undefined): Promise<void> {
  if (!token) return;
  await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

/** Revokes every session of the user except `keepSessionId`. */
export async function destroyOtherSessions(userId: string, keepSessionId: string | null): Promise<void> {
  await prisma.session.deleteMany({ where: { userId, ...(keepSessionId ? { NOT: { id: keepSessionId } } : {}) } });
}

export interface CookieSpec {
  name: string;
  value: string;
  httpOnly: boolean;
  sameSite: "lax";
  secure: boolean;
  path: string;
  maxAge: number;
}

export function sessionCookie(token: string, expiresAt: Date): CookieSpec {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: env.secureCookies,
    path: "/",
    maxAge: Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  };
}

export function clearedSessionCookie(): CookieSpec {
  return { ...sessionCookie("", new Date()), maxAge: 0 };
}
