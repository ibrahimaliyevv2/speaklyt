import { beforeAll, describe, expect, it } from "vitest";
import { GET as analyticsGET } from "@/app/api/analytics/route";
import { GET as dashboardGET } from "@/app/api/dashboard/route";
import { prisma } from "@/server/db";
import { resetRateLimits } from "@/server/rate-limit";
import { createMeeting, makeReq, registerTestUser, type TestUser } from "./helpers";

let u: TestUser;
const DAY = 86_400_000;

beforeAll(async () => {
  await resetRateLimits();
  u = await registerTestUser("Dash");
  const now = Date.now();
  const m1 = await createMeeting(u, { title: "Today", transcript: true, analysis: true, audioDuration: 100, createdAt: new Date(now - 1000) });
  await createMeeting(u, { title: "3 days ago", audioDuration: 50, language: "en", detectedLanguage: "en", createdAt: new Date(now - 3 * DAY) });
  await createMeeting(u, { title: "Failed", status: "FAILED", audioDuration: null, language: "auto", detectedLanguage: null, createdAt: new Date(now - 10 * DAY) });
  await createMeeting(u, { title: "Old", audioDuration: 1000, createdAt: new Date(now - 60 * DAY) });
  await prisma.actionItem.createMany({
    data: [
      { meetingId: m1.id, workspaceId: u.workspaceId, title: "a", status: "OPEN", source: "AI" },
      { meetingId: m1.id, workspaceId: u.workspaceId, title: "b", status: "IN_PROGRESS", source: "MANUAL" },
      { meetingId: m1.id, workspaceId: u.workspaceId, title: "c", status: "DONE", source: "MANUAL", completedAt: new Date() },
    ],
  });
});

describe("dashboard", () => {
  it("matches inserted data", async () => {
    const res = await dashboardGET(makeReq("GET", "/api/dashboard", { cookie: u.cookie }));
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.totals).toEqual({ meetings: 4, recordedSeconds: 1150, processedMeetings: 3, pendingActionItems: 2 });
    expect(d.recentMeetings.map((m: { title: string }) => m.title)).toEqual(["Today", "3 days ago", "Failed", "Old"]);
    expect(d.recentMeetings[0].openActionItemCount).toBe(2);
    expect(d.recentMeetings[0].actionItemCount).toBe(3);
    expect(d.recentMeetings[0].summaryPreview).toContain("büdcəni");
    expect(d.activity).toHaveLength(30);
    expect(d.activity[29].date).toBe(new Date().toISOString().slice(0, 10));
    expect(d.activity[29].meetings).toBe(1);
    expect(d.activity[29].recordedSeconds).toBe(100);
    expect(d.activity[26].meetings).toBe(1);
    expect(d.activity.reduce((s: number, a: { meetings: number }) => s + a.meetings, 0)).toBe(3);
    expect(d.languageDistribution).toEqual([
      { key: "az", count: 2 },
      { key: "en", count: 1 },
      { key: "unknown", count: 1 },
    ]);
    expect(d.recentInsights[0]).toMatchObject({ type: "decision", text: "Beta cümə günü buraxılacaq", timestamp: 4.5 });
    expect(d.recentInsights[1]).toMatchObject({ type: "keyPoint" });
  });
});

describe("analytics", () => {
  it("computes totals and zero-filled series", async () => {
    const res = await analyticsGET(makeReq("GET", "/api/analytics?range=30d", { cookie: u.cookie }));
    expect(res.status).toBe(200);
    const a = await res.json();
    expect(a.bucket).toBe("day");
    expect(a.series).toHaveLength(30);
    expect(a.totals).toMatchObject({
      meetings: 3,
      recordedSeconds: 150,
      avgDurationSeconds: 75,
      processedMeetings: 2,
      failedMeetings: 1,
      actionItemsCreated: 3,
      actionItemsCompleted: 1,
      decisions: 1,
      salesMeetings: 1,
    });
    expect(a.totals.completionRate).toBeCloseTo(1 / 3);
    expect(a.sentimentDistribution.find((s: { key: string }) => s.key === "positive").count).toBe(1);
    expect(a.actionItemsByStatus).toEqual([
      { key: "OPEN", count: 1 },
      { key: "IN_PROGRESS", count: 1 },
      { key: "DONE", count: 1 },
    ]);
    expect(a.actionItemsBySource).toEqual([
      { key: "AI", count: 1 },
      { key: "MANUAL", count: 2 },
    ]);

    const week = await (await analyticsGET(makeReq("GET", "/api/analytics?range=90d", { cookie: u.cookie }))).json();
    expect(week.bucket).toBe("week");
    expect(week.totals.meetings).toBe(4);
    expect(new Date(`${week.series[0].bucketStart}T00:00:00Z`).getUTCDay()).toBe(1); // Monday
    expect(week.series.reduce((s: number, b: { meetings: number }) => s + b.meetings, 0)).toBe(4);
    const year = await (await analyticsGET(makeReq("GET", "/api/analytics?range=365d", { cookie: u.cookie }))).json();
    expect(year.bucket).toBe("month");
    expect(year.series[0].bucketStart.endsWith("-01")).toBe(true);
    expect((await analyticsGET(makeReq("GET", "/api/analytics?range=2d", { cookie: u.cookie }))).status).toBe(400);
    expect((await (await analyticsGET(makeReq("GET", "/api/analytics", { cookie: u.cookie }))).json()).range).toBe("30d");
  });
});
