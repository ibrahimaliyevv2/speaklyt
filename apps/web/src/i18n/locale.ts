import "server-only";
import { cookies, headers } from "next/headers";
import { DEFAULT_UI_LOCALE, UI_LOCALES, type UiLocale } from "@speaklyt/shared";

export const LOCALE_COOKIE = "NEXT_LOCALE";

export function isUiLocale(value: unknown): value is UiLocale {
  return typeof value === "string" && (UI_LOCALES as readonly string[]).includes(value);
}

/**
 * Interface language for the current request:
 * NEXT_LOCALE cookie (kept in sync with users.locale on sign-in and when the
 * preference changes) → Accept-Language → default.
 */
export async function resolveLocale(): Promise<UiLocale> {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isUiLocale(cookieLocale)) return cookieLocale;

  const accept = (await headers()).get("accept-language") ?? "";
  for (const part of accept.split(",")) {
    const tag = part.split(";")[0]?.trim().toLowerCase().slice(0, 2);
    if (isUiLocale(tag)) return tag;
  }
  return DEFAULT_UI_LOCALE;
}
