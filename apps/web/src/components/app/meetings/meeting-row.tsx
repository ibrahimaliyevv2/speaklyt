"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatTimestamp, isTerminalMeetingStatus } from "@speaklyt/shared";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { MeetingSummaryDTO } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { useAppFormat } from "../lib/format";
import { useLanguageName } from "../lib/languages";
import { LanguageTag } from "../primitives";
import { StatusBadge } from "../status-badge";
import { DeleteMeetingDialog, RenameMeetingDialog } from "./meeting-dialogs";

/** Detected language when known, else the requested one; tooltip explains both. */
export function MeetingLanguage({ meeting }: { meeting: Pick<MeetingSummaryDTO, "language" | "detectedLanguage"> }) {
  const t = useTranslations("app.meetings.languageTag");
  const name = useLanguageName();
  const detected = meeting.detectedLanguage;
  const requested = meeting.language;
  if (detected) {
    const title =
      requested === "auto"
        ? t("autoDetected", { language: name(detected) })
        : requested !== detected
          ? t("requestedDetected", { requested: name(requested), detected: name(detected) })
          : t("language", { language: name(detected) });
    return <LanguageTag code={detected} title={title} />;
  }
  if (requested === "auto") return <LanguageTag code={t("autoShort")} title={t("autoPending")} />;
  return <LanguageTag code={requested} title={t("requested", { language: name(requested) })} />;
}

export function MeetingRow({ meeting, actions = true }: { meeting: MeetingSummaryDTO; actions?: boolean }) {
  const t = useTranslations("app.meetings");
  const fmt = useAppFormat();
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const processing = !isTerminalMeetingStatus(meeting.status);
  const duration = meeting.audioDuration != null ? formatTimestamp(meeting.audioDuration) : "—";

  return (
    <li className="group relative flex items-center hover:bg-accent focus-within:bg-accent">
      <Link
        href={`/app/meetings/${meeting.id}`}
        className={cn(
          "focus-ring grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-lg px-4 py-3",
          "md:grid-cols-[minmax(0,1fr)_104px_64px_44px_72px_minmax(0,auto)]",
        )}
      >
        <div className="min-w-0">
          <p className="truncate text-h4 font-medium">{meeting.title}</p>
          <p className="flex min-w-0 items-center gap-1.5 truncate text-small text-muted-foreground md:hidden">
            <span>{fmt.dateShort(meeting.createdAt)}</span>
            <span aria-hidden>·</span>
            <span className="font-mono text-caption tabular-nums">{duration}</span>
            <span aria-hidden>·</span>
            <MeetingLanguage meeting={meeting} />
            {meeting.openActionItemCount > 0 ? (
              <>
                <span aria-hidden>·</span>
                <span>{t("openItems", { count: meeting.openActionItemCount })}</span>
              </>
            ) : null}
          </p>
          <p className="hidden truncate text-small text-muted-foreground md:block">
            {meeting.summaryPreview ?? meeting.originalFileName}
          </p>
        </div>
        <span className="hidden text-small text-muted-foreground md:block">{fmt.date(meeting.createdAt)}</span>
        <span className="timestamp hidden md:block">{duration}</span>
        <span className="hidden md:block">
          <MeetingLanguage meeting={meeting} />
        </span>
        <span className="hidden text-small text-muted-foreground tabular-nums md:block">
          {meeting.openActionItemCount > 0 ? t("openItems", { count: meeting.openActionItemCount }) : ""}
        </span>
        <span className="flex justify-end">
          <StatusBadge status={meeting.status} stage={meeting.processingStage} progress={meeting.processingProgress} />
        </span>
      </Link>
      {actions ? (
        <div className="pr-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-9" aria-label={t("row.actions", { title: meeting.title })}>
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem asChild>
                <Link href={`/app/meetings/${meeting.id}`}>
                  <ExternalLink aria-hidden />
                  {t("row.open")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setRenameOpen(true)}>
                <Pencil aria-hidden />
                {t("row.rename")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
                <Trash2 aria-hidden />
                {t("row.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <RenameMeetingDialog meeting={meeting} open={renameOpen} onOpenChange={setRenameOpen} />
          <DeleteMeetingDialog meeting={meeting} open={deleteOpen} onOpenChange={setDeleteOpen} />
        </div>
      ) : null}
      {processing && meeting.status === "PROCESSING" ? (
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-info transition-transform duration-300"
          style={{ transform: `scaleX(${Math.max(0.02, meeting.processingProgress / 100)})` }}
        />
      ) : null}
    </li>
  );
}

export function MeetingRowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <ul aria-hidden className="divide-y rounded-lg border bg-card">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex items-center gap-4 px-4 py-3">
          <div className="min-w-0 flex-1 space-y-2 py-0.5">
            <div className="h-4 w-2/5 animate-pulse rounded-sm bg-muted" />
            <div className="h-3.5 w-3/5 animate-pulse rounded-sm bg-muted" />
          </div>
          <div className="hidden h-3.5 w-20 animate-pulse rounded-sm bg-muted md:block" />
          <div className="h-6 w-20 animate-pulse rounded-md bg-muted" />
        </li>
      ))}
    </ul>
  );
}
