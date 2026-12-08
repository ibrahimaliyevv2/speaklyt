"use client";

import { CircleAlert, CircleSlash } from "lucide-react";
import { useTranslations } from "next-intl";
import type { MeetingStatus, ProcessingStage } from "@speaklyt/shared";
import { cn } from "@/lib/utils";

type Tone = "success" | "info" | "warning" | "danger" | "neutral";

const TONE: Record<Tone, string> = {
  success: "bg-success-subtle text-success-fg",
  info: "bg-info-subtle text-info-fg",
  warning: "bg-warning-subtle text-warning-fg",
  danger: "bg-danger-subtle text-danger-fg",
  neutral: "bg-neutral-subtle text-neutral-fg",
};

export const ACTIVE_STAGES = ["PREPARING_AUDIO", "TRANSCRIBING", "ANALYZING", "GENERATING_INSIGHTS"] as const;

/** "Transcribing · 42%" for processing, plain status label otherwise. */
export function useStatusLabel() {
  const ts = useTranslations("app.status");
  const tg = useTranslations("app.stages");
  return (status: MeetingStatus, stage: ProcessingStage | null, progress: number, cancelRequested = false) => {
    if (cancelRequested && (status === "PROCESSING" || status === "QUEUED")) return ts("cancelling");
    if (status === "PROCESSING" && stage && (ACTIVE_STAGES as readonly string[]).includes(stage)) {
      const label = tg(stage);
      return progress > 0 && progress < 100 ? ts("stageProgress", { stage: label, progress }) : label;
    }
    return ts(status);
  };
}

export function StatusBadge({
  status,
  stage = null,
  progress = 0,
  cancelRequested = false,
  live = false,
  className,
}: {
  status: MeetingStatus;
  stage?: ProcessingStage | null;
  progress?: number;
  cancelRequested?: boolean;
  /** Live-updating badge (detail page) → role="status". */
  live?: boolean;
  className?: string;
}) {
  const label = useStatusLabel()(status, stage, progress, cancelRequested);
  const tone: Tone =
    status === "COMPLETED"
      ? "success"
      : status === "PROCESSING"
        ? "info"
        : status === "FAILED"
          ? "danger"
          : "neutral";

  return (
    <span
      role={live ? "status" : undefined}
      className={cn(
        "inline-flex h-6 max-w-full shrink-0 items-center gap-1.5 rounded-md px-2 text-caption font-medium whitespace-nowrap",
        TONE[tone],
        status === "CANCELLED" && "text-muted-foreground",
        className,
      )}
    >
      {status === "FAILED" ? (
        <CircleAlert className="size-3.5" aria-hidden />
      ) : status === "CANCELLED" ? (
        <CircleSlash className="size-3.5" aria-hidden />
      ) : status === "QUEUED" ? (
        <span className="size-1.5 rounded-full ring-1 ring-neutral" aria-hidden />
      ) : status === "PROCESSING" ? (
        <span className="size-1.5 rounded-full bg-info motion-safe:animate-pulse" aria-hidden />
      ) : (
        <span className="size-1.5 rounded-full bg-success" aria-hidden />
      )}
      <span className="truncate tabular-nums">{label}</span>
    </span>
  );
}

/** Dot + word sentiment label (§2.3). */
export function SentimentLabel({ value, className }: { value: string; className?: string }) {
  const t = useTranslations("app.sentiment");
  const dot =
    value === "positive" ? "bg-success" : value === "negative" ? "bg-danger" : value === "mixed" ? "bg-warning" : "bg-neutral";
  const known = ["positive", "neutral", "negative", "mixed"].includes(value);
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span className={cn("size-2 rounded-full", dot)} aria-hidden />
      {known ? t(value as "positive") : value}
    </span>
  );
}
