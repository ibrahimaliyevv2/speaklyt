"use client";

import { useTranslations } from "next-intl";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSystemStatus } from "@/lib/api/hooks";
import type { SystemStatusDTO } from "@/lib/api/types";
import { cn } from "@/lib/utils";

type Health = "ok" | "warn" | "down" | "checking";

export function systemHealth(s: SystemStatusDTO | undefined): Health {
  if (!s) return "checking";
  if (s.worker === "offline") return "down";
  if (s.llm.status !== "available") return "warn";
  return "ok";
}

function Dot({ health }: { health: Health }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2 shrink-0 rounded-full",
        health === "ok" && "bg-success",
        health === "warn" && "bg-warning",
        health === "down" && "bg-danger",
        health === "checking" && "ring-1 ring-neutral",
      )}
    />
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded-sm bg-surface-sunken px-1 py-0.5 font-mono text-caption text-foreground">{children}</code>
  );
}

/** Subtle AI-services indicator with a popover explaining how to fix problems. */
export function SystemStatusIndicator({ className }: { className?: string }) {
  const t = useTranslations("app.system");
  const { data, isError } = useSystemStatus();
  const health: Health = isError ? "down" : systemHealth(data);
  const summary =
    health === "ok" ? t("ready") : health === "checking" ? t("checking") : health === "warn" ? t("attention") : t("offline");

  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          "focus-ring flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-small text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground",
          className,
        )}
        aria-label={t("buttonLabel", { status: summary })}
      >
        <Dot health={health} />
        <span className="truncate">{summary}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-80 space-y-3 text-small">
        <p className="text-h4 font-semibold">{t("title")}</p>
        <dl className="divide-y rounded-md border">
          <div className="flex items-center justify-between gap-3 px-3 py-2">
            <dt className="text-muted-foreground">{t("worker")}</dt>
            <dd className="flex items-center gap-1.5 font-medium">
              <Dot health={data?.worker === "online" ? "ok" : data ? "down" : "checking"} />
              {data ? (data.worker === "online" ? t("online") : t("offlineShort")) : t("checking")}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 px-3 py-2">
            <dt className="text-muted-foreground">{t("llm")}</dt>
            <dd className="flex min-w-0 items-center gap-1.5 font-medium">
              <Dot
                health={
                  !data ? "checking" : data.llm.status === "available" ? "ok" : data.llm.status === "unknown" ? "checking" : "warn"
                }
              />
              <span className="truncate">{data ? t(`llmStatus.${data.llm.status}`) : t("checking")}</span>
            </dd>
          </div>
          {data?.llm.model ? (
            <div className="flex items-center justify-between gap-3 px-3 py-2">
              <dt className="text-muted-foreground">{t("llmModel")}</dt>
              <dd className="truncate font-mono text-caption">{data.llm.model}</dd>
            </div>
          ) : null}
          {data?.stt ? (
            <div className="flex items-center justify-between gap-3 px-3 py-2">
              <dt className="text-muted-foreground">{t("sttModel")}</dt>
              <dd className="truncate font-mono text-caption">{data.stt.model}</dd>
            </div>
          ) : null}
          {data ? (
            <div className="flex items-center justify-between gap-3 px-3 py-2">
              <dt className="text-muted-foreground">{t("queue")}</dt>
              <dd className="tabular-nums">{t("queueValue", { pending: data.queue.pending, running: data.queue.running })}</dd>
            </div>
          ) : null}
        </dl>
        {health === "down" ? (
          <p className="text-muted-foreground">
            {t.rich("fixWorker", { code: (c) => <Code>{c}</Code> })}
          </p>
        ) : null}
        {data?.worker === "online" && data.llm.status === "model_missing" ? (
          <p className="text-muted-foreground">
            {t.rich("fixModel", {
              model: data.llm.model ?? "<model>",
              code: (c) => <Code>{c}</Code>,
            })}
          </p>
        ) : null}
        {data?.worker === "online" && data.llm.status === "unreachable" ? (
          <p className="text-muted-foreground">
            {t.rich("fixOllama", { code: (c) => <Code>{c}</Code> })}
          </p>
        ) : null}
        {health === "ok" ? <p className="text-muted-foreground">{t("allGood")}</p> : null}
      </PopoverContent>
    </Popover>
  );
}
