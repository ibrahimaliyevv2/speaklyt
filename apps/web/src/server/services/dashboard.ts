import "server-only";
import { decisionSchema, keyPointSchema } from "@speaklyt/shared";
import { Prisma } from "@/generated/prisma/client";
import type { CountByKey, DashboardDTO, InsightDTO } from "@/lib/api/types";
import { getAccessibleWorkspaceIds } from "../authz";
import { prisma } from "../db";
import { iso } from "../dto";
import { meetingSummaryInclude } from "./mappers";
import { toSummaries } from "./meetings";

const DAY_MS = 86_400_000;

export function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** UTC timestamp literal for raw SQL (columns are `timestamp` without time zone, stored in UTC). */
export function ts(d: Date) {
  return Prisma.sql`${d.toISOString().slice(0, 23)}::timestamp`;
}

/** `SQL IN (...)` list for workspace ids (never empty). */
export function inList(ids: string[]) {
  return Prisma.join(ids.length ? ids : ["__none__"]);
}

export async function languageDistribution(workspaceIds: string[], from?: Date): Promise<CountByKey[]> {
  const rows = await prisma.$queryRaw<{ key: string; count: bigint }[]>`
    SELECT COALESCE(detected_language, NULLIF(language, 'auto'), 'unknown') AS key, count(*) AS count
    FROM meetings
    WHERE workspace_id IN (${inList(workspaceIds)})
      ${from ? Prisma.sql`AND created_at >= ${ts(from)}` : Prisma.empty}
    GROUP BY 1
    ORDER BY count DESC, key ASC`;
  return rows.map((r) => ({ key: r.key, count: Number(r.count) }));
}

export async function getDashboardData(userId: string): Promise<DashboardDTO> {
  const workspaceIds = await getAccessibleWorkspaceIds(userId);
  const inWs = { workspaceId: { in: workspaceIds } };
  const today = startOfUtcDay(new Date());
  const from = new Date(today.getTime() - 29 * DAY_MS);

  const [meetings, duration, processed, pendingItems, recent, activityRows, languages, analyses] = await Promise.all([
    prisma.meeting.count({ where: inWs }),
    prisma.meeting.aggregate({ where: inWs, _sum: { audioDuration: true } }),
    prisma.meeting.count({ where: { ...inWs, status: "COMPLETED" } }),
    prisma.actionItem.count({ where: { ...inWs, status: { in: ["OPEN", "IN_PROGRESS"] } } }),
    prisma.meeting.findMany({
      where: inWs,
      include: meetingSummaryInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5,
    }),
    prisma.$queryRaw<{ day: string; meetings: bigint; seconds: number | null }[]>`
      SELECT to_char(created_at, 'YYYY-MM-DD') AS day, count(*) AS meetings, COALESCE(sum(audio_duration), 0)::float8 AS seconds
      FROM meetings
      WHERE workspace_id IN (${inList(workspaceIds)}) AND created_at >= ${ts(from)}
      GROUP BY 1`,
    languageDistribution(workspaceIds),
    prisma.meetingAnalysis.findMany({
      where: { meeting: inWs },
      orderBy: { updatedAt: "desc" },
      take: 10,
      select: { decisions: true, keyPoints: true, updatedAt: true, meeting: { select: { id: true, title: true } } },
    }),
  ]);

  const byDay = new Map(activityRows.map((r) => [r.day, r]));
  const activity: DashboardDTO["activity"] = [];
  for (let i = 0; i < 30; i++) {
    const date = ymd(new Date(from.getTime() + i * DAY_MS));
    const r = byDay.get(date);
    activity.push({ date, meetings: r ? Number(r.meetings) : 0, recordedSeconds: r ? Number(r.seconds ?? 0) : 0 });
  }

  const decisions: InsightDTO[] = [];
  const keyPoints: InsightDTO[] = [];
  for (const a of analyses) {
    const meeting = { id: a.meeting.id, title: a.meeting.title };
    const createdAt = iso(a.updatedAt);
    for (const d of Array.isArray(a.decisions) ? a.decisions : []) {
      const p = decisionSchema.safeParse(d);
      if (p.success) decisions.push({ type: "decision", text: p.data.decision, timestamp: p.data.timestamp, meeting, createdAt });
    }
    for (const k of Array.isArray(a.keyPoints) ? a.keyPoints : []) {
      const p = keyPointSchema.safeParse(k);
      if (p.success) keyPoints.push({ type: "keyPoint", text: p.data.point, timestamp: p.data.timestamp, meeting, createdAt });
    }
  }

  return {
    totals: {
      meetings,
      recordedSeconds: duration._sum.audioDuration ?? 0,
      processedMeetings: processed,
      pendingActionItems: pendingItems,
    },
    recentMeetings: await toSummaries(recent),
    activity,
    languageDistribution: languages,
    recentInsights: [...decisions, ...keyPoints].slice(0, 10),
  };
}
