import "server-only";
import type { JobType, Prisma } from "@/generated/prisma/client";
import type { SummaryLanguage, TranscriptionLanguage } from "@speaklyt/shared";
import type { TxClient } from "../db";

export type TranscriptionPayload = { language: TranscriptionLanguage; analyze: boolean; summaryLanguage: SummaryLanguage };
export type AnalysisPayload = { summaryLanguage: SummaryLanguage };

export const ACTIVE_JOB_STATUSES = ["PENDING", "RUNNING"] as const;

/** Locks the meeting row for the rest of the transaction (one active job per meeting). */
export async function lockMeeting(tx: TxClient, meetingId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM meetings WHERE id = ${meetingId} FOR UPDATE`;
  return rows.length > 0;
}

/** Inserts a PENDING job and NOTIFYs the worker (delivered on COMMIT). */
export async function enqueueJob(
  tx: TxClient,
  meetingId: string,
  jobType: JobType,
  payload: TranscriptionPayload | AnalysisPayload,
): Promise<string> {
  const job = await tx.processingJob.create({
    data: { meetingId, jobType, status: "PENDING", payload: payload as unknown as Prisma.InputJsonValue },
    select: { id: true },
  });
  await tx.$executeRaw`SELECT pg_notify('speaklyt_jobs', ${job.id})`;
  return job.id;
}
