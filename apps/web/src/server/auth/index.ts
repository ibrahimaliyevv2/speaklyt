import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { UserDTO } from "@/lib/api/types";
import { prisma } from "../db";
import { toUserDTO } from "../dto";
import { ApiError } from "../http/errors";
import { dummyVerify, verifyPassword } from "./password";
import { SESSION_COOKIE, validateSessionToken } from "./session";

export {
  createSession,
  destroySession,
  destroySessionByToken,
  destroyOtherSessions,
  validateSessionToken,
  sessionCookie,
  clearedSessionCookie,
  SESSION_COOKIE,
} from "./session";
export { hashPassword, verifyPassword } from "./password";

export interface CurrentUser {
  user: UserDTO;
  sessionId: string;
}

/**
 * Signed-in user for the current request (Server Components / route handlers),
 * cached per request. Does not slide the session (cookies can't be set from
 * Server Components); API route handlers slide it via `handle()`.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = await validateSessionToken(token, { slide: false });
  return session ? { user: toUserDTO(session.user), sessionId: session.sessionId } : null;
});

/** Route handlers: 401 when not signed in. */
export async function requireUser(): Promise<CurrentUser> {
  const current = await getCurrentUser();
  if (!current) throw new ApiError("UNAUTHORIZED");
  return current;
}

/** Server Components / layouts: redirect to /login when not signed in. */
export async function requireUserOrRedirect(nextPath?: string): Promise<CurrentUser> {
  const current = await getCurrentUser();
  if (!current) {
    // `reauth=1` tells proxy.ts not to bounce a stale cookie back to /app.
    const params = new URLSearchParams({ reauth: "1" });
    if (nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")) params.set("next", nextPath);
    redirect(`/login?${params.toString()}`);
  }
  return current;
}

/** Timing-safe credential check (dummy verify for unknown emails). */
export async function verifyLogin(email: string, password: string): Promise<UserDTO | null> {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user) {
    await dummyVerify(password);
    return null;
  }
  return (await verifyPassword(user.passwordHash, password)) ? toUserDTO(user) : null;
}
