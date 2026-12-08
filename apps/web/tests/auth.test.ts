import { beforeEach, describe, expect, it } from "vitest";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { GET as meGET } from "@/app/api/auth/me/route";
import { POST as registerPOST } from "@/app/api/auth/register/route";
import { POST as localePOST } from "@/app/api/locale/route";
import { DELETE as accountDELETE } from "@/app/api/me/route";
import { POST as passwordPOST } from "@/app/api/me/password/route";
import { PATCH as prefsPATCH } from "@/app/api/me/preferences/route";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import {
  createSession,
  destroySession,
  hashToken,
  SESSION_REFRESH_AFTER_MS,
  validateSessionToken,
} from "@/server/auth/session";
import { prisma } from "@/server/db";
import { resetRateLimits } from "@/server/rate-limit";
import { cookieFrom, makeReq, randomIp, registerTestUser, setCookies, uniqueEmail } from "./helpers";

beforeEach(async () => {
  await resetRateLimits();
});

describe("password hashing", () => {
  it("hashes with argon2id and verifies", async () => {
    const h = await hashPassword("correct horse");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(h).toContain("m=19456,t=2,p=1");
    expect(await verifyPassword(h, "correct horse")).toBe(true);
    expect(await verifyPassword(h, "wrong")).toBe(false);
    expect(await verifyPassword("not-a-hash", "x")).toBe(false);
  });
});

describe("session lifecycle", () => {
  it("creates, validates, slides, expires and destroys sessions", async () => {
    const u = await registerTestUser();
    const s = await createSession(u.id, { userAgent: "vitest", ipAddress: "1.2.3.4" });
    const row = await prisma.session.findUniqueOrThrow({ where: { id: s.sessionId } });
    expect(row.tokenHash).toBe(hashToken(s.token));
    expect(row.tokenHash).not.toBe(s.token);

    const v = await validateSessionToken(s.token);
    expect(v?.user.id).toBe(u.id);
    expect(v?.refreshed).toBe(false);

    // Last used > 1h ago → slides and reports refreshed
    await prisma.session.update({
      where: { id: s.sessionId },
      data: { lastUsedAt: new Date(Date.now() - SESSION_REFRESH_AFTER_MS - 1000), expiresAt: new Date(Date.now() + 1000 * 60) },
    });
    const slid = await validateSessionToken(s.token);
    expect(slid?.refreshed).toBe(true);
    expect(slid!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);

    // Expired → null and deleted
    await prisma.session.update({ where: { id: s.sessionId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await validateSessionToken(s.token)).toBeNull();
    expect(await prisma.session.findUnique({ where: { id: s.sessionId } })).toBeNull();

    const s2 = await createSession(u.id);
    await destroySession(s2.sessionId);
    expect(await validateSessionToken(s2.token)).toBeNull();
    expect(await validateSessionToken("garbage")).toBeNull();
  });
});

describe("register / login / logout routes", () => {
  it("registers a user with personal workspace + OWNER membership and sets cookies", async () => {
    const email = uniqueEmail();
    const res = await registerPOST(
      makeReq("POST", "/api/auth/register", {
        body: { name: "  Aysel  ", email: email.toUpperCase(), password: "password123" },
        headers: { "accept-language": "az-AZ,az;q=0.9" },
      }),
    );
    expect(res.status).toBe(201);
    const { user } = await res.json();
    expect(user.email).toBe(email);
    expect(user.name).toBe("Aysel");
    expect(user.locale).toBe("az");
    const cookies = setCookies(res).join("\n");
    expect(cookies).toMatch(/speaklyt_session=[^;]+; Path=\/; Max-Age=\d+; SameSite=Lax; HttpOnly/);
    expect(cookies).not.toMatch(/speaklyt_session=[^\n]*Secure/); // APP_URL is http
    expect(cookies).toContain("NEXT_LOCALE=az");
    const members = await prisma.workspaceMember.findMany({ where: { userId: user.id }, include: { workspace: true } });
    expect(members).toHaveLength(1);
    expect(members[0]!.role).toBe("OWNER");
    expect(members[0]!.workspace.ownerId).toBe(user.id);

    const dup = await registerPOST(makeReq("POST", "/api/auth/register", { body: { name: "X", email, password: "password123" } }));
    expect(dup.status).toBe(409);
    expect((await dup.json()).error.details.reason).toBe("EMAIL_TAKEN");
  });

  it("validates register input", async () => {
    const res = await registerPOST(makeReq("POST", "/api/auth/register", { body: { name: "", email: "nope", password: "short" } }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(body.error.details.fieldErrors).sort()).toEqual(["email", "name", "password"]);
    const malformed = await registerPOST(
      makeReq("POST", "/api/auth/register", { rawBody: "{not json", headers: { "content-type": "application/json" } }),
    );
    expect(malformed.status).toBe(400);
  });

  it("logs in, reads /me, logs out", async () => {
    const u = await registerTestUser("Login User");
    const bad = await loginPOST(makeReq("POST", "/api/auth/login", { body: { email: u.email, password: "wrongpass" } }));
    expect(bad.status).toBe(401);
    expect((await bad.json()).error.message).toBe("Invalid email or password");
    const unknown = await loginPOST(makeReq("POST", "/api/auth/login", { body: { email: uniqueEmail(), password: "whatever1" } }));
    expect(unknown.status).toBe(401);

    const ok = await loginPOST(makeReq("POST", "/api/auth/login", { body: { email: ` ${u.email.toUpperCase()} `, password: u.password } }));
    expect(ok.status).toBe(200);
    const cookie = cookieFrom(ok, "speaklyt_session")!;
    expect(cookieFrom(ok, "NEXT_LOCALE")).toBe("NEXT_LOCALE=en");

    const me = await meGET(makeReq("GET", "/api/auth/me", { cookie }));
    expect(me.status).toBe(200);
    const meBody = await me.json();
    expect(meBody.user.id).toBe(u.id);
    expect(meBody.workspaces[0].isPersonal).toBe(true);
    expect(meBody.preferences.autoAnalyze).toBe(true);

    const out = await logoutPOST(makeReq("POST", "/api/auth/logout", { cookie }));
    expect(out.status).toBe(204);
    expect(setCookies(out).join()).toMatch(/speaklyt_session=; Path=\/; Max-Age=0/);
    expect((await meGET(makeReq("GET", "/api/auth/me", { cookie }))).status).toBe(401);
    // Logout without a session is fine
    expect((await logoutPOST(makeReq("POST", "/api/auth/logout"))).status).toBe(204);
  });

  it("returns 401 without a session", async () => {
    const res = await meGET(makeReq("GET", "/api/auth/me"));
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHORIZED");
  });

  it("changes password and revokes other sessions", async () => {
    const u = await registerTestUser();
    const other = await loginPOST(makeReq("POST", "/api/auth/login", { body: { email: u.email, password: u.password } }));
    const otherCookie = cookieFrom(other, "speaklyt_session")!;

    const wrong = await passwordPOST(
      makeReq("POST", "/api/me/password", { cookie: u.cookie, body: { currentPassword: "nope-nope", newPassword: "newpassword1" } }),
    );
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error.details.fieldErrors.currentPassword).toEqual(["INVALID_PASSWORD"]);

    const ok = await passwordPOST(
      makeReq("POST", "/api/me/password", { cookie: u.cookie, body: { currentPassword: u.password, newPassword: "newpassword1" } }),
    );
    expect(ok.status).toBe(204);
    expect((await meGET(makeReq("GET", "/api/auth/me", { cookie: u.cookie }))).status).toBe(200);
    expect((await meGET(makeReq("GET", "/api/auth/me", { cookie: otherCookie }))).status).toBe(401);
    const relogin = await loginPOST(makeReq("POST", "/api/auth/login", { body: { email: u.email, password: "newpassword1" } }));
    expect(relogin.status).toBe(200);
  });

  it("sets NEXT_LOCALE via /api/locale and preferences", async () => {
    const u = await registerTestUser();
    const res = await localePOST(makeReq("POST", "/api/locale", { cookie: u.cookie, body: { locale: "az" } }));
    expect(res.status).toBe(204);
    expect(setCookies(res).join()).toMatch(/NEXT_LOCALE=az; Path=\/; Max-Age=31536000; SameSite=Lax/);
    expect(setCookies(res).join()).not.toContain("HttpOnly");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).locale).toBe("az");

    const anon = await localePOST(makeReq("POST", "/api/locale", { body: { locale: "en" } }));
    expect(anon.status).toBe(204);
    expect((await localePOST(makeReq("POST", "/api/locale", { body: { locale: "fr" } }))).status).toBe(400);

    const prefs = await prefsPATCH(makeReq("PATCH", "/api/me/preferences", { cookie: u.cookie, body: { locale: "en", retentionDays: 30 } }));
    expect(prefs.status).toBe(200);
    expect((await prefs.json()).retentionDays).toBe(30);
    expect(cookieFrom(prefs, "NEXT_LOCALE")).toBe("NEXT_LOCALE=en");
    expect((await prefsPATCH(makeReq("PATCH", "/api/me/preferences", { cookie: u.cookie, body: {} }))).status).toBe(400);
    expect((await prefsPATCH(makeReq("PATCH", "/api/me/preferences", { cookie: u.cookie, body: { retentionDays: 0 } }))).status).toBe(400);
  });

  it("deletes the account after password confirmation", async () => {
    const u = await registerTestUser();
    const wrong = await accountDELETE(makeReq("DELETE", "/api/me", { cookie: u.cookie, body: { password: "badbadbad" } }));
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error.details.fieldErrors.password).toEqual(["INVALID_PASSWORD"]);
    const ok = await accountDELETE(makeReq("DELETE", "/api/me", { cookie: u.cookie, body: { password: u.password } }));
    expect(ok.status).toBe(204);
    expect(await prisma.user.findUnique({ where: { id: u.id } })).toBeNull();
    expect(await prisma.workspace.count({ where: { ownerId: u.id } })).toBe(0);
  });
});

describe("CSRF origin check", () => {
  it("rejects cross-origin and origin-less mutating requests with 403", async () => {
    const u = await registerTestUser();
    const evil = await logoutPOST(makeReq("POST", "/api/auth/logout", { cookie: u.cookie, origin: "https://evil.example" }));
    expect(evil.status).toBe(403);
    expect((await evil.json()).error.code).toBe("FORBIDDEN");
    const none = await loginPOST(makeReq("POST", "/api/auth/login", { origin: null, body: { email: u.email, password: u.password } }));
    expect(none.status).toBe(403);
    const sameSite = await loginPOST(
      makeReq("POST", "/api/auth/login", {
        origin: null,
        headers: { "sec-fetch-site": "same-origin" },
        body: { email: u.email, password: u.password },
      }),
    );
    expect(sameSite.status).toBe(200);
    // GET requests are not subject to the origin check
    expect((await meGET(makeReq("GET", "/api/auth/me", { cookie: u.cookie, origin: "https://evil.example" }))).status).toBe(200);
  });
});

describe("rate limiting", () => {
  it("limits login attempts per ip+email with 429 + Retry-After", async () => {
    const ip = randomIp();
    const email = uniqueEmail();
    for (let i = 0; i < 10; i++) {
      const r = await loginPOST(makeReq("POST", "/api/auth/login", { ip, body: { email, password: "whatever1" } }));
      expect(r.status).toBe(401);
    }
    const limited = await loginPOST(makeReq("POST", "/api/auth/login", { ip, body: { email, password: "whatever1" } }));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    const body = await limited.json();
    expect(body.error.code).toBe("RATE_LIMITED");
    expect(body.error.details.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("limits registrations per ip", async () => {
    const ip = randomIp();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await registerPOST(makeReq("POST", "/api/auth/register", { ip, body: { name: "R", email: uniqueEmail(), password: "password123" } }));
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses[5]).toBe(429);
  });
});
