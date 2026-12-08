"use client";

import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { UI_LOCALES, type UiLocale } from "@speaklyt/shared";
import { useSetLocale } from "@/lib/api/hooks";
import { cn } from "@/lib/utils";

type LocaleSwitcherProps = {
  className?: string;
  /** "compact" = EN | AZ text toggle (nav, footer). "full" = native language names (menus, settings). */
  variant?: "compact" | "full";
};

const NATIVE_NAMES: Record<UiLocale, string> = { en: "English", az: "Azərbaycanca" };

/**
 * EN / AZ interface-language switch. Persists via POST /api/locale (cookie, and
 * the user's profile when signed in); `useSetLocale` refreshes the router so
 * server components re-render in the new language.
 */
export function LocaleSwitcher({ className, variant = "compact" }: LocaleSwitcherProps) {
  const current = useLocale();
  const t = useTranslations("common.localeSwitcher");
  const setLocale = useSetLocale();

  const choose = (locale: UiLocale) => {
    if (locale === current || setLocale.isPending) return;
    setLocale.mutate(locale, {
      onError: () => toast.error(t("error")),
    });
  };

  return (
    <div
      role="group"
      aria-label={t("label")}
      aria-busy={setLocale.isPending || undefined}
      className={cn("inline-flex items-center text-small", className)}
    >
      {UI_LOCALES.map((locale, i) => {
        const active = locale === current;
        return (
          <span key={locale} className="inline-flex items-center">
            {i > 0 ? (
              <span aria-hidden className="px-0.5 text-subtle-foreground">
                {variant === "compact" ? "|" : "·"}
              </span>
            ) : null}
            <button
              type="button"
              lang={locale}
              aria-pressed={active}
              aria-label={variant === "compact" ? NATIVE_NAMES[locale] : undefined}
              disabled={setLocale.isPending}
              onClick={() => choose(locale)}
              className={cn(
                "focus-ring inline-flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 font-medium transition-colors duration-150 ease-standard disabled:cursor-wait",
                active
                  ? "text-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {variant === "compact" ? locale.toUpperCase() : NATIVE_NAMES[locale]}
            </button>
          </span>
        );
      })}
    </div>
  );
}
