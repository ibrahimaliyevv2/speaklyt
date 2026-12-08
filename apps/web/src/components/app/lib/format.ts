"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useFormatter, useTranslations } from "next-intl";

const subscribeNoop = () => () => {};

/**
 * The viewer's time zone. Server render + hydration use UTC (the next-intl
 * request time zone), then the client switches to the browser's zone, so
 * there is no hydration mismatch.
 */
export function useViewerTimeZone(): string {
  return useSyncExternalStore(
    subscribeNoop,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    () => "UTC",
  );
}

/** Locale-aware formatters for app data (dates, sizes, durations). */
export function useAppFormat() {
  const f = useFormatter();
  const t = useTranslations("app.units");
  const timeZone = useViewerTimeZone();

  const date = useCallback(
    (iso: string) => f.dateTime(new Date(iso), { dateStyle: "medium", timeZone }),
    [f, timeZone],
  );
  const dateTime = useCallback(
    (iso: string) => f.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", timeZone }),
    [f, timeZone],
  );
  const dateShort = useCallback(
    (iso: string) => f.dateTime(new Date(iso), { month: "short", day: "numeric", timeZone }),
    [f, timeZone],
  );
  /** Calendar dates ("YYYY-MM-DD") are timezone-free: format them in UTC. */
  const calendarDate = useCallback(
    (ymd: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) =>
      f.dateTime(new Date(`${ymd}T00:00:00Z`), { ...opts, timeZone: "UTC" }),
    [f],
  );
  const relative = useCallback((iso: string) => f.relativeTime(new Date(iso), new Date()), [f]);
  const number = useCallback((n: number, opts?: Intl.NumberFormatOptions) => f.number(n, opts), [f]);
  const percent = useCallback(
    (fraction: number) => f.number(fraction, { style: "percent", maximumFractionDigits: 0 }),
    [f],
  );

  const bytes = useCallback(
    (b: number) => {
      if (b < 1024) return t("bytes", { value: f.number(b) });
      const units = ["kb", "mb", "gb"] as const;
      let v = b / 1024;
      let i = 0;
      while (v >= 1024 && i < units.length - 1) {
        v /= 1024;
        i++;
      }
      return t(units[i], { value: f.number(v, { maximumFractionDigits: v >= 10 ? 0 : 1 }) });
    },
    [f, t],
  );

  /** "1 h 5 min" / "12 min" / "45 s". */
  const duration = useCallback(
    (seconds: number | null | undefined) => {
      if (seconds == null) return "—";
      const s = Math.round(seconds);
      if (s < 60) return t("seconds", { value: s });
      const h = Math.floor(s / 3600);
      const m = Math.round((s % 3600) / 60);
      return h > 0 ? t("hoursMinutes", { h, m }) : t("minutes", { value: m });
    },
    [t],
  );

  /** Total recorded time as hours with one decimal ("12.5 h"). */
  const hours = useCallback(
    (seconds: number) => t("hours", { value: f.number(seconds / 3600, { maximumFractionDigits: 1 }) }),
    [f, t],
  );

  return useMemo(
    () => ({ date, dateTime, dateShort, calendarDate, relative, number, percent, bytes, duration, hours, timeZone }),
    [date, dateTime, dateShort, calendarDate, relative, number, percent, bytes, duration, hours, timeZone],
  );
}
