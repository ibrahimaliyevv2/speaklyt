import "server-only";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { ZodError } from "zod";
import type { User } from "@/generated/prisma/client";
import type { UserDTO } from "@/lib/api/types";
import { clearedSessionCookie, SESSION_COOKIE, sessionCookie, validateSessionToken, type CookieSpec } from "../auth/session";
import { toUserDTO } from "../dto";
import { env } from "../env";
import { clientIp, enforceRateLimit } from "../rate-limit";
import { ApiError } from "./errors";
import { validationError } from "./parse";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function serializeCookie(c: Pick<CookieSpec, "name" | "value" | "path" | "maxAge"> & Partial<CookieSpec>): string {
  const parts = [`${c.name}=${encodeURIComponent(c.value)}`, `Path=${c.path}`, `Max-Age=${c.maxAge}`];
  if (c.maxAge === 0) parts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  if (c.sameSite) parts.push("SameSite=Lax");
  if (c.httpOnly) parts.push("HttpOnly");
  if (c.secure) parts.push("Secure");
  return parts.join("; ");
}

export function json(data: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(data), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...init.headers },
  });
}

export function noContent(headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", ...headers } });
}

export function errorResponse(e: ApiError): Response {
  return json(e.toBody(), { status: e.status, headers: e.headers });
}

/** CSRF: Origin must equal APP_URL's origin or the request's own origin; else Sec-Fetch-Site: same-origin. */
export function checkSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (origin) {
    const allowed = new Set<string>([env.appOrigin]);
    try {
      allowed.add(new URL(req.url).origin);
    } catch {
      /* ignore */
    }
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (host) {
      const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || new URL(req.url).protocol.replace(":", "");
      allowed.add(`${proto}://${host}`);
    }
    if (allowed.has(origin)) return;
    throw new ApiError("FORBIDDEN", "Cross-origin request rejected");
  }
  if (req.headers.get("sec-fetch-site") === "same-origin") return;
  throw new ApiError("FORBIDDEN", "Cross-origin request rejected");
}

export interface HandlerContext<P> {
  req: NextRequest;
  params: P;
  ip: string;
  /** Queue a Set-Cookie on the final response. */
  setCookie: (c: CookieSpec) => void;
}

export interface AuthedContext<P> extends HandlerContext<P> {
  user: User;
  userDTO: UserDTO;
  userId: string;
  sessionId: string;
}

export interface OptionalAuthContext<P> extends HandlerContext<P> {
  user: User | null;
  sessionId: string | null;
}

type RouteFn<P> = (req: NextRequest, ctx?: { params: Promise<P> }) => Promise<Response>;

interface BaseOptions {
  /** Skip the general per-user/IP limit (rare). */
  skipGeneralLimit?: boolean;
}

async function run<P>(
  req: NextRequest,
  ctx: { params: Promise<P> } | undefined,
  mode: "user" | "optional" | "public",
  opts: BaseOptions,
  fn: (c: HandlerContext<P> & { user: User | null; sessionId: string | null }) => Promise<Response>,
): Promise<Response> {
  const cookiesOut: CookieSpec[] = [];
  const finish = (res: Response) => {
    for (const c of cookiesOut) res.headers.append("Set-Cookie", serializeCookie(c));
    return res;
  };
  try {
    if (MUTATING.has(req.method.toUpperCase())) checkSameOrigin(req);
    const ip = clientIp(req);
    let user: User | null = null;
    let sessionId: string | null = null;
    if (mode !== "public") {
      const token = req.cookies.get(SESSION_COOKIE)?.value;
      const session = await validateSessionToken(token);
      if (session) {
        user = session.user;
        sessionId = session.sessionId;
        if (session.refreshed) cookiesOut.push(sessionCookie(token!, session.expiresAt));
      } else if (token) {
        cookiesOut.push(clearedSessionCookie());
      }
      if (mode === "user" && !user) throw new ApiError("UNAUTHORIZED");
    }
    if (!opts.skipGeneralLimit) await enforceRateLimit("general", user ? `u:${user.id}` : `ip:${ip}`);
    const params = ((await ctx?.params) ?? {}) as P;
    const res = await fn({ req, params, ip, setCookie: (c) => cookiesOut.push(c), user, sessionId });
    return finish(res);
  } catch (e) {
    return finish(toErrorResponse(e));
  }
}

export function toErrorResponse(e: unknown): Response {
  if (e instanceof ApiError) return errorResponse(e);
  if (e instanceof ZodError) return errorResponse(validationError(e));
  const requestId = randomUUID();
  console.error(`[api] unhandled error (requestId=${requestId})`, e);
  return errorResponse(new ApiError("INTERNAL", `Internal server error (request id ${requestId})`));
}

/** Route that requires a signed-in user (401 otherwise). */
export function userRoute<P = Record<string, never>>(
  fn: (c: AuthedContext<P>) => Promise<Response>,
  opts: BaseOptions = {},
): RouteFn<P> {
  return (req, ctx) =>
    run(req, ctx, "user", opts, (c) =>
      fn({ ...c, user: c.user!, userId: c.user!.id, userDTO: toUserDTO(c.user!), sessionId: c.sessionId! }),
    );
}

/** Public route; `user` is resolved when a valid session cookie is present. */
export function publicRoute<P = Record<string, never>>(
  fn: (c: OptionalAuthContext<P>) => Promise<Response>,
  opts: BaseOptions & { resolveUser?: boolean } = {},
): RouteFn<P> {
  return (req, ctx) => run(req, ctx, opts.resolveUser ? "optional" : "public", opts, fn);
}
