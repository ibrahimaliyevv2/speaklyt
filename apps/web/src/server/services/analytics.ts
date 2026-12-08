import "server-only";
import { ACTION_ITEM_SOURCES, ACTION_ITEM_STATUSES, SENTIMENT_LEVELS } from "@speaklyt/shared";
import { Prisma } from "@/generated/prisma/client";
import type { AnalyticsDTO, AnalyticsRange } from "@/lib/api/types";
import { getAccessibleWorkspaceIds } from "../authz";
import { prisma } from "../db";
import { iso } from "../dto";
import { inList, languageDistribution, startOfUtcDay, ts, ymd } from "./dashboard";

const DAY_MS = 86_400_000;
const RANGE_DAYS: Record<AnalyticsRange, number> = { "7d": 7, "30d": 30, "90d": 90, "365d": 365 };
const BUCKET: Record<AnalyticsRange, AnalyticsDTO["bucket"]> = { "7d": "day", "30d": "day", "90d": "week", "365d": "month" };

/** Start of the bucket containing `d` (weeks start Monday, UTC). */
function bucketStart(d: Date, bucket: AnalyticsDTO["bucket"]): Date {
  const day = startOfUtcDay(d);
  if (bucket === "day") return day;
  if (bucket === "week") {
    const dow = (day.getUTCDay() + 6) % 7; // Mon=0
    return new Date(day.getTime() - dow * DAY_MS);
  }
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
}

function nextBucket(d: Date, bucket: AnalyticsDTO["bucket"]): Date {
  if (bucket === "day") return new Date(d.getTime() + DAY_MS);
  if (bucket === "week") return new Date(d.getTime() + 7 * DAY_MS);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}

const n = (v: bigint | number | null | undefined) => (v == null ? 0 : Number(v));

export async function getAnalytics(userId: string, range: AnalyticsRange): Promise<AnalyticsDTO> {
  const workspaceIds = await getAccessibleWorkspaceIds(userId);
  const ws = inList(workspaceIds);
  const to = new Date();
  // Window covers exactly `range` UTC days including today.
  const from = new Date(startOfUtcDay(to).getTime() - (RANGE_DAYS[range] - 1) * DAY_MS);
  const bucket = BUCKET[range];
  const trunc = Prisma.raw(`'${bucket}'`);

  const [meetingTotals] = await prisma.$queryRaw<
    { meetings: bigint; seconds: number | null; avg_duration: number | null; processed: bigint; failed: bigint; avg_processing: number | null }[]
  >`
    SELECT count(*) AS meetings,
           COALESCE(sum(audio_duration), 0)::float8 AS seconds,
           avg(audio_duration)::float8 AS avg_duration,
           count(*) FILTER (WHERE status = 'COMPLETED') AS processed,
           count(*) FILTER (WHERE status = 'FAILED') AS failed,
           avg(EXTRACT(EPOCH FROM (processed_at - created_at))) FILTER (WHERE processed_at IS NOT NULL)::float8 AS avg_processing
    FROM meetings
    WHERE workspace_id IN (${ws}) AND created_at >= ${ts(from)}`;

  const [itemTotals] = await prisma.$queryRaw<{ created: bigint; created_done: bigint; completed: bigint }[]>`
    SELECT count(*) FILTER (WHERE created_at >= ${ts(from)}) AS created,
           count(*) FILTER (WHERE created_at >= ${ts(from)} AND status = 'DONE') AS created_done,
           count(*) FILTER (WHERE completed_at >= ${ts(from)}) AS completed
    FROM action_items
    WHERE workspace_id IN (${ws}) AND (created_at >= ${ts(from)} OR completed_at >= ${ts(from)})`;

  const [analysisTotals] = await prisma.$queryRaw<{ decisions: bigint | null; sales: bigint }[]>`
    SELECT COALESCE(sum(CASE WHEN jsonb_typeof(a.decisions) = 'array' THEN jsonb_array_length(a.decisions) ELSE 0 END), 0)::bigint AS decisions,
           count(*) FILTER (WHERE a.sales_insights IS NOT NULL AND a.sales_insights <> 'null'::jsonb) AS sales
    FROM meeting_analyses a JOIN meetings m ON m.id = a.meeting_id
    WHERE m.workspace_id IN (${ws}) AND m.created_at >= ${ts(from)}`;

  const sentimentRows = await prisma.$queryRaw<{ key: string; count: bigint }[]>`
    SELECT a.sentiment->>'overall' AS key, count(*) AS count
    FROM meeting_analyses a JOIN meetings m ON m.id = a.meeting_id
    WHERE m.workspace_id IN (${ws}) AND m.created_at >= ${ts(from)} AND jsonb_typeof(a.sentiment) = 'object'
    GROUP BY 1`;

  const meetingSeries = await prisma.$queryRaw<{ b: string; meetings: bigint; seconds: number | null }[]>`
    SELECT to_char(date_trunc(${trunc}, created_at), 'YYYY-MM-DD') AS b, count(*) AS meetings,
           COALESCE(sum(audio_duration), 0)::float8 AS seconds
    FROM meetings WHERE workspace_id IN (${ws}) AND created_at >= ${ts(from)} GROUP BY 1`;
  const createdSeries = await prisma.$queryRaw<{ b: string; c: bigint }[]>`
    SELECT to_char(date_trunc(${trunc}, created_at), 'YYYY-MM-DD') AS b, count(*) AS c
    FROM action_items WHERE workspace_id IN (${ws}) AND created_at >= ${ts(from)} GROUP BY 1`;
  const completedSeries = await prisma.$queryRaw<{ b: string; c: bigint }[]>`
    SELECT to_char(date_trunc(${trunc}, completed_at), 'YYYY-MM-DD') AS b, count(*) AS c
    FROM action_items WHERE workspace_id IN (${ws}) AND completed_at >= ${ts(from)} GROUP BY 1`;

  const itemsInWindow = { workspaceId: { in: workspaceIds }, createdAt: { gte: from } };
  const [byStatus, bySource, languages] = await Promise.all([
    prisma.actionItem.groupBy({ by: ["status"], where: itemsInWindow, _count: { _all: true } }),
    prisma.actionItem.groupBy({ by: ["source"], where: itemsInWindow, _count: { _all: true } }),
    languageDistribution(workspaceIds, from),
  ]);

  const mMap = new Map(meetingSeries.map((r) => [r.b, r]));
  const cMap = new Map(createdSeries.map((r) => [r.b, n(r.c)]));
  const dMap = new Map(completedSeries.map((r) => [r.b, n(r.c)]));
  const series: AnalyticsDTO["series"] = [];
  for (let b = bucketStart(from, bucket); b.getTime() <= to.getTime(); b = nextBucket(b, bucket)) {
    const key = ymd(b);
    const m = mMap.get(key);
    series.push({
      bucketStart: key,
      meetings: m ? n(m.meetings) : 0,
      recordedSeconds: m ? Number(m.seconds ?? 0) : 0,
      actionItemsCreated: cMap.get(key) ?? 0,
      actionItemsCompleted: dMap.get(key) ?? 0,
    });
  }

  const created = n(itemTotals?.created);
  const sentimentMap = new Map(sentimentRows.map((r) => [r.key, n(r.count)]));
  const statusMap = new Map(byStatus.map((r) => [r.status as string, r._count._all]));
  const sourceMap = new Map(bySource.map((r) => [r.source as string, r._count._all]));

  return {
    range,
    from: iso(from),
    to: iso(to),
    bucket,
    totals: {
      meetings: n(meetingTotals?.meetings),
      recordedSeconds: Number(meetingTotals?.seconds ?? 0),
      avgDurationSeconds: meetingTotals?.avg_duration ?? null,
      processedMeetings: n(meetingTotals?.processed),
      failedMeetings: n(meetingTotals?.failed),
      avgProcessingSeconds: meetingTotals?.avg_processing ?? null,
      actionItemsCreated: created,
      actionItemsCompleted: n(itemTotals?.completed),
      completionRate: created > 0 ? n(itemTotals?.created_done) / created : null,
      decisions: n(analysisTotals?.decisions),
      salesMeetings: n(analysisTotals?.sales),
    },
    series,
    languageDistribution: languages,
    sentimentDistribution: SENTIMENT_LEVELS.map((key) => ({ key, count: sentimentMap.get(key) ?? 0 })),
    actionItemsByStatus: ACTION_ITEM_STATUSES.map((key) => ({ key, count: statusMap.get(key) ?? 0 })),
    actionItemsBySource: ACTION_ITEM_SOURCES.map((key) => ({ key, count: sourceMap.get(key) ?? 0 })),
  };
}
