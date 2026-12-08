import "server-only";
import type { NextRequest } from "next/server";
import { DEFAULT_UI_LOCALE, UI_LOCALES, type UiLocale } from "@speaklyt/shared";
import type { CookieSpec } from "../auth/session";

// Same name as LOCALE_COOKIE in src/i18n/locale.ts (kept literal to avoid importing next/headers here).
export const LOCALE_COOKIE_NAME = "NEXT_LOCALE";

function isUiLocale(v: unknown): v is UiLocale {
  return typeof v === "string" && (UI_LOCALES as readonly string[]).includes(v);
}

/** NEXT_LOCALE cookie → Accept-Language → default (mirrors resolveLocale()). */
export function localeFromRequest(req: NextRequest): UiLocale {
  const c = req.cookies.get(LOCALE_COOKIE_NAME)?.value;
  if (isUiLocale(c)) return c;
  for (const part of (req.headers.get("accept-language") ?? "").split(",")) {
    const tag = part.split(";")[0]?.trim().toLowerCase().slice(0, 2);
    if (isUiLocale(tag)) return tag;
  }
  return DEFAULT_UI_LOCALE;
}

/** `NEXT_LOCALE=<locale>; Path=/; Max-Age=31536000; SameSite=Lax` (readable by JS). */
export function localeCookie(locale: UiLocale): CookieSpec {
  return { name: LOCALE_COOKIE_NAME, value: locale, path: "/", maxAge: 31_536_000, sameSite: "lax", httpOnly: false, secure: false };
}
