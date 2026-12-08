import { beforeAll, describe, expect, it } from "vitest";
import { GET as statusGET } from "@/app/api/system/status/route";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { resetRateLimits } from "@/server/rate-limit";
import { createMeeting, makeReq, registerTestUser, type TestUser } from "./helpers";

let u: TestUser;
beforeAll(async () => {
  await resetRateLimits();
  u = await registerTestUser("Ələkbər Şükürov");
});

describe("system status", () => {
  it("reports the worker offline when unreachable and counts the queue", async () => {
    const started = Date.now();
    const res = await statusGET(makeReq("GET", "/api/system/status", { cookie: u.cookie }));
    expect(Date.now() - started).toBeLessThan(5000);
    expect(res.status).toBe(200);
    const s = await res.json();
    expect(s).toMatchObject({ worker: "offline", workerId: null, stt: null, llm: { model: null, status: "unknown" } });
    expect(s.maxUploadBytes).toBe(env.MAX_UPLOAD_SIZE);
    expect(typeof s.queue.pending).toBe("number");
    const pending = await prisma.processingJob.count({ where: { status: "PENDING" } });
    expect(s.queue.pending).toBe(pending);
    expect((await statusGET(makeReq("GET", "/api/system/status"))).status).toBe(401);
  });
});

describe("UTF-8 storage", () => {
  it("round-trips Azerbaijani text through the database", async () => {
    const text = "ə Ə ğ Ğ ı İ ş Ş ç Ç ö Ö ü Ü — Привет";
    const m = await createMeeting(u, { title: text, data: { description: `Təsvir: ${text}` } });
    const back = await prisma.meeting.findUniqueOrThrow({ where: { id: m.id } });
    expect(back.title).toBe(text);
    expect(back.description).toBe(`Təsvir: ${text}`);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(user.name).toBe("Ələkbər Şükürov");
    const [row] = await prisma.$queryRaw<{ enc: string }[]>`SELECT pg_encoding_to_char(encoding) AS enc FROM pg_database WHERE datname = current_database()`;
    expect(row!.enc).toBe("UTF8");
    const found = await prisma.meeting.findMany({ where: { title: { contains: "ĞĞ".slice(0, 1) + " ı", mode: "insensitive" } } });
    expect(found.some((f) => f.id === m.id)).toBe(true);
  });
});
