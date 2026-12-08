import "server-only";
import type { PreferencesDTO } from "@/lib/api/types";
import { prisma } from "../db";
import { toPreferencesDTO } from "../dto";

export async function getPreferences(userId: string): Promise<PreferencesDTO> {
  return toPreferencesDTO(await prisma.user.findUniqueOrThrow({ where: { id: userId } }));
}

export async function updatePreferences(userId: string, input: Partial<PreferencesDTO>): Promise<PreferencesDTO> {
  const data: Partial<PreferencesDTO> = {};
  for (const key of Object.keys(input) as (keyof PreferencesDTO)[]) {
    if (input[key] !== undefined) (data as Record<string, unknown>)[key] = input[key];
  }
  return toPreferencesDTO(await prisma.user.update({ where: { id: userId }, data }));
}

/** Sets users.locale (used by POST /api/locale). */
export async function setUserLocale(userId: string, locale: PreferencesDTO["locale"]): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { locale } });
}
