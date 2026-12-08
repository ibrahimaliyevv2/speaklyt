import "server-only";
import type { User } from "@/generated/prisma/client";
import type { PreferencesDTO, UserDTO } from "@/lib/api/types";
import {
  SUMMARY_LANGUAGES,
  TRANSCRIPTION_LANGUAGES,
  type SummaryLanguage,
  type TranscriptionLanguage,
} from "@speaklyt/shared";

export const iso = (d: Date) => d.toISOString();
export const isoOrNull = (d: Date | null | undefined) => (d ? d.toISOString() : null);
export const isoDateOnly = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export function asTranscriptionLanguage(v: string): TranscriptionLanguage {
  return (TRANSCRIPTION_LANGUAGES as readonly string[]).includes(v) ? (v as TranscriptionLanguage) : "auto";
}

export function asSummaryLanguage(v: string): SummaryLanguage {
  return (SUMMARY_LANGUAGES as readonly string[]).includes(v) ? (v as SummaryLanguage) : "same";
}

export function toUserDTO(u: Pick<User, "id" | "name" | "email" | "avatarUrl" | "locale" | "createdAt">): UserDTO {
  return { id: u.id, name: u.name, email: u.email, avatarUrl: u.avatarUrl, locale: u.locale, createdAt: iso(u.createdAt) };
}

export function toPreferencesDTO(u: User): PreferencesDTO {
  return {
    locale: u.locale,
    defaultTranscriptionLanguage: asTranscriptionLanguage(u.defaultTranscriptionLanguage),
    defaultSummaryLanguage: asSummaryLanguage(u.defaultSummaryLanguage),
    autoAnalyze: u.autoAnalyze,
    retentionDays: u.retentionDays,
    deleteAudioAfterProcessing: u.deleteAudioAfterProcessing,
  };
}
