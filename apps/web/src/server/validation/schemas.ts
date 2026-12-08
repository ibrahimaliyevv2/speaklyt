import "server-only";
import { z } from "zod";
import {
  ACTION_ITEM_SOURCES,
  ACTION_ITEM_STATUSES,
  LANGUAGE_CODES,
  MEETING_STATUSES,
  SUMMARY_LANGUAGES,
  TRANSCRIPTION_LANGUAGES,
  UI_LOCALES,
} from "@speaklyt/shared";
import type {
  ActionItemListFilters,
  AnalyticsRange,
  ChangePasswordBody,
  CreateActionItemBody,
  DeleteAccountBody,
  LoginBody,
  MeetingListFilters,
  ReanalyzeBody,
  RegisterBody,
  UpdateActionItemBody,
  UpdateMeetingBody,
  UpdatePreferencesBody,
  UpdateProfileBody,
} from "@/lib/api/types";
import { emptyToUndefined, isoDate, limitParam, nonEmptyObject, nullableText, repeatable, trimmed } from "./common";

const AT_LEAST_ONE = "At least one field is required";
const email = z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : v), z.email().max(254));

// ── Auth ─────────────────────────────────────────────────────────────────────
export const registerSchema = z.object({
  name: trimmed(1, 100),
  email,
  password: z.string().min(8).max(128),
});

export const loginSchema = z.object({
  email: z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : v), z.string().min(1).max(254)),
  password: z.string().min(1).max(128),
});

// ── Meetings ─────────────────────────────────────────────────────────────────
const optionalQ = z.preprocess(emptyToUndefined, z.string().trim().max(200).optional());
const optionalCursor = z.preprocess(emptyToUndefined, z.string().max(512).optional());

export const meetingListQuerySchema = z.object({
  q: optionalQ,
  status: repeatable(z.enum(MEETING_STATUSES)),
  language: z.preprocess(emptyToUndefined, z.enum(LANGUAGE_CODES).optional()),
  cursor: optionalCursor,
  limit: limitParam,
});

export const updateMeetingSchema = z
  .object({ title: trimmed(1, 200).optional(), description: nullableText(2000).optional() })
  .refine(nonEmptyObject, AT_LEAST_ONE);

export const reanalyzeSchema = z.object({ summaryLanguage: z.enum(SUMMARY_LANGUAGES) });

export const exportQuerySchema = z.object({ format: z.enum(["txt", "pdf", "json"]) });

// ── Action items ─────────────────────────────────────────────────────────────
export const actionItemListQuerySchema = z.object({
  q: optionalQ,
  status: repeatable(z.enum(ACTION_ITEM_STATUSES)),
  meetingId: z.preprocess(emptyToUndefined, z.string().max(64).optional()),
  source: z.preprocess(emptyToUndefined, z.enum(ACTION_ITEM_SOURCES).optional()),
  cursor: optionalCursor,
  limit: limitParam,
});

const nullableIsoDate = z.preprocess((v) => (v === "" ? null : v), isoDate.nullable());

export const createActionItemSchema = z.object({
  meetingId: z.string().trim().min(1).max(64),
  title: trimmed(1, 300),
  description: nullableText(2000).optional(),
  assignee: nullableText(200).optional(),
  dueDate: nullableIsoDate.optional(),
  status: z.enum(ACTION_ITEM_STATUSES).optional(),
});

export const updateActionItemSchema = z
  .object({
    title: trimmed(1, 300).optional(),
    description: nullableText(2000).optional(),
    assignee: nullableText(200).optional(),
    dueDate: nullableIsoDate.optional(),
    status: z.enum(ACTION_ITEM_STATUSES).optional(),
  })
  .refine(nonEmptyObject, AT_LEAST_ONE);

// ── Dashboard & analytics ────────────────────────────────────────────────────
export const analyticsQuerySchema = z.object({
  range: z.preprocess(emptyToUndefined, z.enum(["7d", "30d", "90d", "365d"]).default("30d")),
});

// ── Settings & account ───────────────────────────────────────────────────────
export const updatePreferencesSchema = z
  .object({
    locale: z.enum(UI_LOCALES).optional(),
    defaultTranscriptionLanguage: z.enum(TRANSCRIPTION_LANGUAGES).optional(),
    defaultSummaryLanguage: z.enum(SUMMARY_LANGUAGES).optional(),
    autoAnalyze: z.boolean().optional(),
    retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
    deleteAudioAfterProcessing: z.boolean().optional(),
  })
  .refine(nonEmptyObject, AT_LEAST_ONE);

export const updateProfileSchema = z
  .object({
    name: trimmed(1, 100).optional(),
    email: email.optional(),
    avatarUrl: z
      .preprocess(
        (v) => (typeof v === "string" && v.trim() === "" ? null : v),
        z.string().trim().max(2048).regex(/^https?:\/\//i, "Must be an http(s) URL").pipe(z.url()).nullable(),
      )
      .optional(),
  })
  .refine(nonEmptyObject, AT_LEAST_ONE);

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

export const deleteAccountSchema = z.object({ password: z.string().min(1).max(128) });

export const localeSchema = z.object({ locale: z.enum(UI_LOCALES) });

// ── Compile-time check: z.infer matches the shared request types ────────────
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
export type __SchemaChecks = [
  Assert<Same<z.infer<typeof registerSchema>, RegisterBody>>,
  Assert<Same<z.infer<typeof loginSchema>["password"], LoginBody["password"]>>,
  Assert<Same<z.infer<typeof updateMeetingSchema>, UpdateMeetingBody>>,
  Assert<Same<z.infer<typeof reanalyzeSchema>, ReanalyzeBody>>,
  Assert<Same<Omit<z.infer<typeof meetingListQuerySchema>, "limit">, Omit<MeetingListFilters, "limit">>>,
  Assert<Same<Omit<z.infer<typeof actionItemListQuerySchema>, "limit">, Omit<ActionItemListFilters, "limit">>>,
  Assert<Same<z.infer<typeof createActionItemSchema>, CreateActionItemBody>>,
  Assert<Same<z.infer<typeof updateActionItemSchema>, UpdateActionItemBody>>,
  Assert<Same<z.infer<typeof updatePreferencesSchema>, UpdatePreferencesBody>>,
  Assert<Same<z.infer<typeof updateProfileSchema>, UpdateProfileBody>>,
  Assert<Same<z.infer<typeof changePasswordSchema>, ChangePasswordBody>>,
  Assert<Same<z.infer<typeof deleteAccountSchema>, DeleteAccountBody>>,
  Assert<Same<z.infer<typeof analyticsQuerySchema>["range"], AnalyticsRange>>,
];
