import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as itemsGET, POST as itemsPOST } from "@/app/api/action-items/route";
import { DELETE as itemDELETE, PATCH as itemPATCH } from "@/app/api/action-items/[id]/route";
import { GET as meetingsGET } from "@/app/api/meetings/route";
import { DELETE as meetingDELETE, GET as meetingGET, PATCH as meetingPATCH } from "@/app/api/meetings/[id]/route";
import { GET as analysisGET } from "@/app/api/meetings/[id]/analysis/route";
import { GET as audioGET } from "@/app/api/meetings/[id]/audio/route";
import { POST as cancelPOST } from "@/app/api/meetings/[id]/cancel/route";
import { GET as exportGET } from "@/app/api/meetings/[id]/export/route";
import { POST as reanalyzePOST } from "@/app/api/meetings/[id]/reanalyze/route";
import { POST as retryPOST } from "@/app/api/meetings/[id]/retry/route";
import { GET as statusGET } from "@/app/api/meetings/[id]/status/route";
import { GET as transcriptGET } from "@/app/api/meetings/[id]/transcript/route";
import { GET as dashboardGET } from "@/app/api/dashboard/route";
import { prisma } from "@/server/db";
import { getStorage } from "@/server/storage";
import { resetRateLimits } from "@/server/rate-limit";
import { createMeeting, ctx, makeReq, registerTestUser, type TestUser } from "./helpers";

let a: TestUser;
let b: TestUser;
let meetingId: string;
let itemId: string;

beforeAll(async () => {
  await resetRateLimits();
  a = await registerTestUser("Alice");
  b = await registerTestUser("Bob");
  const key = `${a.workspaceId}/isolation.mp3`;
  await getStorage().put(key, Buffer.from([0x49, 0x44, 0x33, 1, 2, 3, 4, 5]));
  const m = await createMeeting(a, { transcript: true, analysis: true, audioFilePath: key, status: "FAILED" });
  meetingId = m.id;
  const item = await prisma.actionItem.create({
    data: { meetingId, workspaceId: a.workspaceId, title: "Alice's task", source: "MANUAL", createdById: a.id },
  });
  itemId = item.id;
});

beforeEach(() => resetRateLimits());

describe("data isolation", () => {
  it("owner can access everything", async () => {
    const p = ctx({ id: meetingId });
    expect((await meetingGET(makeReq("GET", `/api/meetings/${meetingId}`, { cookie: a.cookie }), p)).status).toBe(200);
    expect((await transcriptGET(makeReq("GET", "/x", { cookie: a.cookie }), p)).status).toBe(200);
    expect((await analysisGET(makeReq("GET", "/x", { cookie: a.cookie }), p)).status).toBe(200);
    expect((await audioGET(makeReq("GET", "/x", { cookie: a.cookie }), p)).status).toBe(200);
    expect((await exportGET(makeReq("GET", "/x?format=json", { cookie: a.cookie }), p)).status).toBe(200);
  });

  it("other users get 404 for every meeting resource", async () => {
    const p = ctx({ id: meetingId });
    const cookie = b.cookie;
    const responses = [
      await meetingGET(makeReq("GET", "/x", { cookie }), p),
      await statusGET(makeReq("GET", "/x", { cookie }), p),
      await transcriptGET(makeReq("GET", "/x", { cookie }), p),
      await analysisGET(makeReq("GET", "/x", { cookie }), p),
      await audioGET(makeReq("GET", "/x", { cookie }), p),
      await exportGET(makeReq("GET", "/x?format=txt", { cookie }), p),
      await exportGET(makeReq("GET", "/x?format=pdf", { cookie }), p),
      await exportGET(makeReq("GET", "/x?format=json", { cookie }), p),
      await meetingPATCH(makeReq("PATCH", "/x", { cookie, body: { title: "hacked" } }), p),
      await cancelPOST(makeReq("POST", "/x", { cookie }), p),
      await retryPOST(makeReq("POST", "/x", { cookie }), p),
      await reanalyzePOST(makeReq("POST", "/x", { cookie, body: { summaryLanguage: "en" } }), p),
      await meetingDELETE(makeReq("DELETE", "/x", { cookie }), p),
    ];
    for (const r of responses) {
      expect(r.status).toBe(404);
      expect((await r.json()).error.code).toBe("NOT_FOUND");
    }
    // Nonexistent ids look identical
    const missing = await meetingGET(makeReq("GET", "/x", { cookie }), ctx({ id: "does-not-exist" }));
    expect(missing.status).toBe(404);
    // Untouched
    const m = await prisma.meeting.findUniqueOrThrow({ where: { id: meetingId } });
    expect(m.title).not.toBe("hacked");
    expect(await prisma.processingJob.count({ where: { meetingId } })).toBe(0);
  });

  it("other users cannot see, create, edit or delete action items", async () => {
    const cookie = b.cookie;
    const list = await itemsGET(makeReq("GET", "/api/action-items", { cookie }));
    expect((await list.json()).items).toHaveLength(0);
    const byMeeting = await itemsGET(makeReq("GET", `/api/action-items?meetingId=${meetingId}`, { cookie }));
    expect(byMeeting.status).toBe(200);
    expect((await byMeeting.json()).items).toHaveLength(0);

    const create = await itemsPOST(makeReq("POST", "/api/action-items", { cookie, body: { meetingId, title: "Sneaky" } }));
    expect(create.status).toBe(404);
    expect(await prisma.actionItem.count({ where: { meetingId, title: "Sneaky" } })).toBe(0);

    expect((await itemPATCH(makeReq("PATCH", "/x", { cookie, body: { status: "DONE" } }), ctx({ id: itemId }))).status).toBe(404);
    expect((await itemDELETE(makeReq("DELETE", "/x", { cookie }), ctx({ id: itemId }))).status).toBe(404);
    expect((await prisma.actionItem.findUniqueOrThrow({ where: { id: itemId } })).status).toBe("OPEN");
  });

  it("lists and dashboards only include own data", async () => {
    const list = await meetingsGET(makeReq("GET", "/api/meetings", { cookie: b.cookie }));
    expect((await list.json()).items).toHaveLength(0);
    const dash = await dashboardGET(makeReq("GET", "/api/dashboard", { cookie: b.cookie }));
    const d = await dash.json();
    expect(d.totals.meetings).toBe(0);
    expect(d.recentInsights).toHaveLength(0);
    const own = await meetingsGET(makeReq("GET", "/api/meetings", { cookie: a.cookie }));
    expect((await own.json()).items.map((m: { id: string }) => m.id)).toEqual([meetingId]);
  });
});
