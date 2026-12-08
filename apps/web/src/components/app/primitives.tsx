"use client";

import { useId, type ReactNode } from "react";
import { CircleAlert, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** §6.1 page header. */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between",
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        <h1 className="text-h1 font-semibold">{title}</h1>
        {description ? <div className="text-small text-muted-foreground">{description}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export interface Stat {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}

/** §6.2 single bordered stat strip (never 4 cards). */
export function StatStrip({ stats, className }: { stats: Stat[]; className?: string }) {
  return (
    <dl
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border",
        stats.length >= 4 ? "md:grid-cols-4" : stats.length === 3 ? "md:grid-cols-3" : "",
        className,
      )}
    >
      {stats.map((s) => (
        <div key={s.label} className="bg-card px-4 py-4 md:px-5">
          <dt className="text-small text-muted-foreground">{s.label}</dt>
          <dd className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className="text-h2 font-semibold tabular-nums">{s.value}</span>
            {s.hint ? <span className="text-caption text-muted-foreground">{s.hint}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function StatStripSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div
      aria-hidden
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border",
        count >= 4 ? "md:grid-cols-4" : "md:grid-cols-3",
      )}
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-2.5 bg-card px-4 py-4 md:px-5">
          <div className="h-3.5 w-24 animate-pulse rounded-sm bg-muted" />
          <div className="h-6 w-16 animate-pulse rounded-sm bg-muted" />
        </div>
      ))}
    </div>
  );
}

/** §6.6 empty state: one line of help, one action. */
export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-start gap-3 rounded-lg border border-dashed px-6 py-10 md:items-center md:text-center",
        className,
      )}
    >
      {Icon ? <Icon className="size-5 text-subtle-foreground" aria-hidden /> : null}
      <div className="space-y-1">
        <p className="text-h4 font-medium">{title}</p>
        {body ? <p className="max-w-sm text-small text-muted-foreground">{body}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** §6.7 inline error state with retry. */
export function ErrorState({
  message,
  detail,
  onRetry,
  retrying,
  className,
}: {
  message: ReactNode;
  detail?: string | null;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  const t = useTranslations("app.common");
  return (
    <div
      role="alert"
      className={cn(
        "flex gap-3 rounded-lg border border-danger/30 bg-danger-subtle px-4 py-3 text-small text-danger-fg",
        className,
      )}
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 space-y-2">
        <p>{message}</p>
        {detail ? (
          <details>
            <summary className="cursor-pointer text-caption">{t("technicalDetails")}</summary>
            <p className="mt-1 font-mono text-caption break-words">{detail}</p>
          </details>
        ) : null}
      </div>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying} className="shrink-0">
          {t("retry")}
        </Button>
      ) : null}
    </div>
  );
}

/** Uppercase mono language code chip (§6.3). */
export function LanguageTag({ code, title, className }: { code: string; title?: string; className?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-5 items-center rounded-sm border px-1.5 font-mono text-[11px] text-muted-foreground uppercase",
        className,
      )}
    >
      {code}
    </span>
  );
}

/** Divided section (§5): heading + optional count, no box. */
export function Section({
  title,
  count,
  children,
  className,
  action,
  id,
}: {
  title: ReactNode;
  count?: number;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
  id?: string;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={id ?? headingId} className={cn("border-t pt-5", className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={id ?? headingId} className="flex items-baseline gap-2 text-h4 font-semibold">
          {title}
          {count !== undefined ? <span className="timestamp">{count}</span> : null}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Label + control + help/error text with proper aria wiring (§6.14). */
export function Field({
  label,
  optional,
  help,
  error,
  children,
  id,
  className,
}: {
  label: ReactNode;
  optional?: boolean;
  help?: ReactNode;
  error?: string;
  id: string;
  children: (aria: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => ReactNode;
  className?: string;
}) {
  const t = useTranslations("app.common");
  const descId = `${id}-desc`;
  const hasDesc = Boolean(error || help);
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-small font-medium">
        {label}
        {optional ? <span className="font-normal text-muted-foreground"> {t("optional")}</span> : null}
      </Label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": hasDesc ? descId : undefined,
      })}
      {error ? (
        <p id={descId} className="text-caption text-destructive">
          {error}
        </p>
      ) : help ? (
        <p id={descId} className="text-caption text-muted-foreground">
          {help}
        </p>
      ) : null}
    </div>
  );
}

/** Settings group card (§6.14): title/description left, fields right, footer. */
export function SettingsGroup({
  title,
  description,
  children,
  footer,
  tone = "default",
  as: As = "section",
  onSubmit,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  tone?: "default" | "danger";
  as?: "section" | "form";
  onSubmit?: React.FormEventHandler<HTMLFormElement>;
}) {
  const headingId = useId();
  return (
    <As
      aria-labelledby={headingId}
      onSubmit={onSubmit as never}
      noValidate={As === "form" ? true : undefined}
      className={cn("rounded-lg border bg-card", tone === "danger" && "border-danger/40")}
    >
      <div className="gap-8 p-5 md:grid md:grid-cols-[220px_minmax(0,1fr)]">
        <div className="mb-5 space-y-1 md:mb-0">
          <h2 id={headingId} className={cn("text-h4 font-semibold", tone === "danger" && "text-danger-fg")}>
            {title}
          </h2>
          {description ? <p className="text-small text-muted-foreground">{description}</p> : null}
        </div>
        <div className="min-w-0 space-y-5">{children}</div>
      </div>
      {footer ? (
        <div className="flex flex-wrap items-center justify-end gap-2 rounded-b-lg border-t bg-muted/40 px-5 py-3">
          {footer}
        </div>
      ) : null}
    </As>
  );
}
