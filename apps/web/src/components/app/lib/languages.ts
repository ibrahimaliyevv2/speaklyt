"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { LANGUAGES } from "@speaklyt/shared";

const KNOWN = ["auto", "same", "az", "en", "tr", "ru", "unknown"] as const;
type Known = (typeof KNOWN)[number];

/** Language name in the current UI language ("Azerbaijani" / "Azərbaycan dili"). */
export function useLanguageName() {
  const t = useTranslations("app.languages");
  return useCallback(
    (code: string | null | undefined) => {
      if (!code) return t("unknown");
      return (KNOWN as readonly string[]).includes(code) ? t(code as Known) : code.toUpperCase();
    },
    [t],
  );
}

/** Native name (for language pickers): "Azərbaycanca", "Türkçe", … */
export function nativeLanguageName(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.nativeName ?? code.toUpperCase();
}
