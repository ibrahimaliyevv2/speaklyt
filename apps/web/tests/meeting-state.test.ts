import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as meetingsGET } from "@/app/api/meetings/route";
import { DELETE as meetingDELETE, GET as meetingGET, PATCH as meetingPATCH } from "@/app/api/meetings/[id]/route";
import { POST as cancelPOST } from "@/app/api/meetings/[id]/cancel/route";
import { POST as reanalyzePOST } from "@/app/api/meetings/[id]/reanalyze/route";
import { POST as retryPOST } from "@/app/api/meetings/[id]/retry/route";
import { GET as statusGET } from "@/app/api/meetings/[id]/status/route";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { getStorage } from "@/server/storage";
import { resetRateLimits } from "@/server/rate-limit";
import fs from "node:fs";
import path from "node:path";
import { addJob, createMeeting, ctx, makeReq, registerTestUser, type TestUser } from "./helpers";

let u: TestUser;
beforeAll(async () => {
  await resetRateLimits();
  u = await registerTestUser("State");
});
beforeEach(() => resetRateLimits());

const post = (fn: typeof cancelPOST, id: string, body?: unknown) =>
  fn(makeReq("POST", "/x", { cookie: u.cookie, body }), ctx({ id }));

async function reason(res: Response) {
  return (await res.json()).error.details?.reason;
}

describe("cancel", () => {
  it("PENDING job → job + meeting CANCELLED", async () => {
    const m = await createMeeting(u, { status: "QUEUED" });
    const job = await addJob(m.id, "TRANSCRIPTION", "PENDING");
    const res = await post(cancelPOST, m.id);
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("CANCELLED");
    expect((await prisma.processingJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("CANCELLED");
    const again = await post(cancelPOST, m.id);
    expect(again.status).toBe(409);
    expect(await reason(again)).toBe("NOT_CANCELLABLE");
  });

  it("RUNNING job → cancel_requested, meeting unchanged", async () => {
    const m = await createMeeting(u, { status: "PROCESSING" });
    const job = await addJob(m.id, "TRANSCRIPTION", "RUNNING");
    const res = await post(cancelPOST, m.id);
    expect(res.status).toBe(200);
    const s = await res.json();
    expect(s.status).toBe("PROCESSING");
    expect(s.cancelRequested).toBe(true);
    expect((await prisma.processingJob.findUniqueOrThrow({ where: { id: job.id } })).cancelRequested).toBe(true);
    const detail = await (await meetingGET(makeReq("GET", "/x", { cookie: u.cookie }), ctx({ id: m.id }))).json();
    expect(detail.canCancel).toBe(false);
    expect(detail.activeJob.cancelRequested).toBe(true);
    expect(await reason(await post(cancelPOST, m.id))).toBe("NOT_CANCELLABLE");
  });

  it("no active job → 409", async () => {
    const m = await createMeeting(u, { status: "COMPLETED" });
    const res = await post(cancelPOST, m.id);
    expect(res.status).toBe(409);
  });
});

describe("retry", () => {
  it("FAILED transcription with audio → new TRANSCRIPTION job with copied payload", async () => {
    const m = await createMeeting(u, { status: "FAILED", audioFilePath: `${u.workspaceId}/r1.mp3`, data: { errorCode: "STT_FAILED", errorMessage: "x", summaryLanguage: "ru" } });
    await addJob(m.id, "TRANSCRIPTION", "FAILED", { language: "tr", analyze: false, summaryLanguage: "en" });
    const before = await (await meetingGET(makeReq("GET", "/x", { cookie: u.cookie }), ctx({ id: m.id }))).json();
    expect(before.canRetry).toBe(true);
    expect(before.errorCode).toBe("STT_FAILED");
    const res = await post(retryPOST, m.id);
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.status).toBe("QUEUED");
    expect(d.errorCode).toBeNull();
    expect(d.activeJob).toMatchObject({ jobType: "TRANSCRIPTION", status: "PENDING", attempts: 0 });
    const job = await prisma.processingJob.findUniqueOrThrow({ where: { id: d.activeJob.id } });
    expect(job.payload).toEqual({ language: "tr", analyze: false, summaryLanguage: "ru" });
    // Active job now → not retryable
    expect(await reason(await post(retryPOST, m.id))).toBe("NOT_RETRYABLE");
  });

  it("FAILED analysis with transcript → ANALYSIS job (no `chained`), even without audio", async () => {
    const m = await createMeeting(u, { status: "FAILED", transcript: true, audioFilePath: null });
    await addJob(m.id, "TRANSCRIPTION", "COMPLETED");
    await new Promise((r) => setTimeout(r, 5));
    await addJob(m.id, "ANALYSIS", "FAILED", { summaryLanguage: "same", chained: true });
    const res = await post(retryPOST, m.id);
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.activeJob.jobType).toBe("ANALYSIS");
    const job = await prisma.processingJob.findUniqueOrThrow({ where: { id: d.activeJob.id } });
    expect(job.payload).toEqual({ summaryLanguage: "same" });
  });

  it("transcription needed but audio deleted → 409 AUDIO_UNAVAILABLE", async () => {
    const m = await createMeeting(u, { status: "CANCELLED", audioFilePath: null });
    await addJob(m.id, "TRANSCRIPTION", "CANCELLED");
    const res = await post(retryPOST, m.id);
    expect(res.status).toBe(409);
    expect(await reason(res)).toBe("AUDIO_UNAVAILABLE");
    expect((await prisma.meeting.findUniqueOrThrow({ where: { id: m.id } })).status).toBe("CANCELLED"); // rolled back
  });

  it("COMPLETED/QUEUED meetings are not retryable", async () => {
    const m = await createMeeting(u, { status: "COMPLETED", audioFilePath: `${u.workspaceId}/x.mp3` });
    expect(await reason(await post(retryPOST, m.id))).toBe("NOT_RETRYABLE");
  });
});

describe("reanalyze", () => {
  it("requires a transcript and no active job", async () => {
    const noTranscript = await createMeeting(u, { status: "COMPLETED" });
    const r1 = await post(reanalyzePOST, noTranscript.id, { summaryLanguage: "en" });
    expect(r1.status).toBe(409);
    expect(await reason(r1)).toBe("NO_TRANSCRIPT");

    const busy = await createMeeting(u, { status: "PROCESSING", transcript: true });
    await addJob(busy.id, "ANALYSIS", "RUNNING", { summaryLanguage: "same" });
    expect(await reason(await post(reanalyzePOST, busy.id, { summaryLanguage: "en" }))).toBe("JOB_ACTIVE");

    expect((await post(reanalyzePOST, busy.id, { summaryLanguage: "xx" })).status).toBe(400);
  });

  it("enqueues ANALYSIS, updates summary language and keeps user-modified items", async () => {
    const m = await createMeeting(u, { status: "COMPLETED", transcript: true, analysis: true });
    await prisma.actionItem.create({
      data: { meetingId: m.id, workspaceId: u.workspaceId, title: "Kept", source: "AI", userModified: true },
    });
    const res = await post(reanalyzePOST, m.id, { summaryLanguage: "en" });
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.status).toBe("QUEUED");
    expect(d.summaryLanguage).toBe("en");
    expect(d.canReanalyze).toBe(false);
    expect(d.activeJob.jobType).toBe("ANALYSIS");
    const job = await prisma.processingJob.findUniqueOrThrow({ where: { id: d.activeJob.id } });
    expect(job.payload).toEqual({ summaryLanguage: "en" });
    expect(d.actionItems.map((i: { title: string }) => i.title)).toContain("Kept");
  });
});

describe("meeting CRUD + status + list", () => {
  it("patches, polls status, lists with filters/pagination and deletes", async () => {
    const own = await registerTestUser("Lister");
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const m = await createMeeting(own, {
        title: `Meeting ${i}`,
        status: i === 0 ? "FAILED" : "COMPLETED",
        language: i % 2 ? "en" : "auto",
        detectedLanguage: i % 2 ? null : "ru",
        createdAt: new Date(Date.now() - (5 - i) * 60_000),
      });
      ids.push(m.id);
    }
    const c = own.cookie;
    const patched = await meetingPATCH(makeReq("PATCH", "/x", { cookie: c, body: { title: "  Renamed ", description: "" } }), ctx({ id: ids[0]! }));
    expect(patched.status).toBe(200);
    const pd = await patched.json();
    expect(pd.title).toBe("Renamed");
    expect(pd.description).toBeNull();
    expect((await meetingPATCH(makeReq("PATCH", "/x", { cookie: c, body: {} }), ctx({ id: ids[0]! }))).status).toBe(400);

    const st = await statusGET(makeReq("GET", "/x", { cookie: c }), ctx({ id: ids[0]! }));
    expect(st.headers.get("cache-control")).toBe("no-store");
    expect((await st.json()).status).toBe("FAILED");

    const page1 = await (await meetingsGET(makeReq("GET", "/api/meetings?limit=2", { cookie: c }))).json();
    expect(page1.items.map((m: { id: string }) => m.id)).toEqual([ids[4], ids[3]]);
    const page2 = await (await meetingsGET(makeReq("GET", `/api/meetings?limit=2&cursor=${page1.nextCursor}`, { cookie: c }))).json();
    expect(page2.items.map((m: { id: string }) => m.id)).toEqual([ids[2], ids[1]]);
    const page3 = await (await meetingsGET(makeReq("GET", `/api/meetings?limit=2&cursor=${page2.nextCursor}`, { cookie: c }))).json();
    expect(page3.items).toHaveLength(1);
    expect(page3.nextCursor).toBeNull();
    expect((await meetingsGET(makeReq("GET", "/api/meetings?cursor=bogus", { cookie: c }))).status).toBe(400);

    const failed = await (await meetingsGET(makeReq("GET", "/api/meetings?status=FAILED&status=CANCELLED", { cookie: c }))).json();
    expect(failed.items).toHaveLength(1);
    const ru = await (await meetingsGET(makeReq("GET", "/api/meetings?language=ru", { cookie: c }))).json();
    expect(ru.items).toHaveLength(3);
    const en = await (await meetingsGET(makeReq("GET", "/api/meetings?language=en", { cookie: c }))).json();
    expect(en.items).toHaveLength(2);
    const q = await (await meetingsGET(makeReq("GET", "/api/meetings?q=renamed", { cookie: c }))).json();
    expect(q.items).toHaveLength(1);

    // Delete with an audio file and a running job
    const key = `${own.workspaceId}/${ids[1]}.mp3`;
    await getStorage().put(key, Buffer.from("ID3abc"));
    await prisma.meeting.update({ where: { id: ids[1]! }, data: { audioFilePath: key } });
    await addJob(ids[1]!, "TRANSCRIPTION", "RUNNING");
    const del = await meetingDELETE(makeReq("DELETE", "/x", { cookie: c }), ctx({ id: ids[1]! }));
    expect(del.status).toBe(204);
    expect(await prisma.meeting.findUnique({ where: { id: ids[1]! } })).toBeNull();
    expect(fs.existsSync(path.join(env.audioStorageRoot, key))).toBe(false);
  });
});
