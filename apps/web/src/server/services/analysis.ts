import "server-only";
import { z } from "zod";
import {
  decisionSchema,
  detailedSummarySectionSchema,
  followUpSuggestionSchema,
  keyPointSchema,
  objectionSchema,
  salesInsightsSchema,
  sentimentSchema,
} from "@speaklyt/shared";
import type { MeetingAnalysis } from "@/generated/prisma/client";
import type { AnalysisDTO } from "@/lib/api/types";
import { requireMeetingAccess } from "../authz";
import { prisma } from "../db";
import { iso } from "../dto";
import { ApiError } from "../http/errors";
import { parseJsonColumn } from "./mappers";

/** Parses each list item individually so one bad item doesn't drop the rest. */
function parseList<T>(schema: z.ZodType<T>, value: unknown, label: string): T[] {
  if (!Array.isArray(value)) {
    if (value != null) console.warn(`[data] expected array in ${label}`);
    return [];
  }
  const out: T[] = [];
  for (const item of value) {
    const r = schema.safeParse(item);
    if (r.success) out.push(r.data);
    else console.warn(`[data] dropped invalid item in ${label}`);
  }
  return out;
}

export function toAnalysisDTO(a: MeetingAnalysis): AnalysisDTO {
  const l = (col: string) => `meeting_analyses.${col}(${a.meetingId})`;
  return {
    meetingId: a.meetingId,
    outputLanguage: a.outputLanguage,
    executiveSummary: a.executiveSummary,
    detailedSummary: parseList(detailedSummarySectionSchema, a.detailedSummary, l("detailed_summary")),
    keyPoints: parseList(keyPointSchema, a.keyPoints, l("key_points")),
    decisions: parseList(decisionSchema, a.decisions, l("decisions")),
    sentiment: parseJsonColumn(sentimentSchema.nullable(), a.sentiment, null, l("sentiment")),
    objections: parseList(objectionSchema, a.objections, l("objections")),
    salesInsights: parseJsonColumn(salesInsightsSchema.nullable(), a.salesInsights, null, l("sales_insights")),
    followUpSuggestions: parseList(followUpSuggestionSchema, a.followUpSuggestions, l("follow_up_suggestions")),
    model: modelOf(a.generationMetadata),
    generatedAt: iso(a.updatedAt),
  };
}

function modelOf(meta: unknown): string {
  const m = (meta ?? {}) as { model?: unknown };
  return typeof m.model === "string" ? m.model : "unknown";
}

/** Internal: analysis DTO for an already-authorized meeting, or null. */
export async function loadAnalysis(meetingId: string): Promise<AnalysisDTO | null> {
  const a = await prisma.meetingAnalysis.findUnique({ where: { meetingId } });
  return a ? toAnalysisDTO(a) : null;
}

export async function getAnalysis(userId: string, meetingId: string): Promise<AnalysisDTO> {
  await requireMeetingAccess(userId, meetingId);
  const a = await loadAnalysis(meetingId);
  if (!a) throw new ApiError("NOT_FOUND", "Analysis not found");
  return a;
}
