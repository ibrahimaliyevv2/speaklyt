"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { isApiError } from "@/lib/api/client";

/** Value that only updates after `delay` ms without changes. */
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/** `true` only after `delay` ms (avoid skeleton flashes on fast loads). */
export function useDelayedFlag(active: boolean, delay = 150): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const id = window.setTimeout(() => setShown(true), delay);
    return () => window.clearTimeout(id);
  }, [active, delay]);
  return active && shown;
}

const CONFLICT_REASONS = [
  "NOT_CANCELLABLE",
  "NOT_RETRYABLE",
  "AUDIO_UNAVAILABLE",
  "NO_TRANSCRIPT",
  "JOB_ACTIVE",
  "EMAIL_TAKEN",
] as const;

/** Localized, user-facing text for any error thrown by the API layer. */
export function useApiErrorMessage() {
  const t = useTranslations("app.apiErrors");
  return useCallback(
    (error: unknown): string => {
      if (!isApiError(error)) return t("INTERNAL");
      if (error.status === 0) return t("NETWORK");
      if (error.code === "CONFLICT") {
        const reason = error.reason;
        if (reason && (CONFLICT_REASONS as readonly string[]).includes(reason)) {
          return t(`conflict.${reason as (typeof CONFLICT_REASONS)[number]}`);
        }
        return t("CONFLICT");
      }
      if (error.code === "RATE_LIMITED") {
        const s = error.retryAfterSeconds;
        return s ? t("RATE_LIMITED_SECONDS", { seconds: s }) : t("RATE_LIMITED");
      }
      return t(error.code);
    },
    [t],
  );
}

/** True when the event target is an editable element (skip global shortcuts). */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type;
    return !["checkbox", "radio", "button", "submit", "range"].includes(type);
  }
  return tag === "TEXTAREA" || tag === "SELECT" || target.getAttribute("role") === "combobox";
}
