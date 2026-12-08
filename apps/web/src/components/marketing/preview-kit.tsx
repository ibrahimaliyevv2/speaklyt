import type { ReactNode } from "react";
import { Check, Lightbulb } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Static building blocks for the landing-page product previews. They mirror the
 * app's real patterns (DESIGN_SYSTEM §6) but are inert: nothing here is
 * focusable, because the previews are illustrations, not working UI.
 * No hooks, so they render in server and client components alike.
 */

type Tone = "success" | "info" | "warning" | "danger" | "neutral";

const TONES: Record<Tone, { badge: string; dot: string }> = {
  success: { badge: "bg-success-subtle text-success-fg", dot: "bg-success" },
  info: { badge: "bg-info-subtle text-info-fg", dot: "bg-info" },
  warning: { badge: "bg-warning-subtle text-warning-fg", dot: "bg-warning" },
  danger: { badge: "bg-danger-subtle text-danger-fg", dot: "bg-danger" },
  neutral: { badge: "bg-neutral-subtle text-neutral-fg", dot: "bg-neutral" },
};

export function StatusPill({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-caption font-medium whitespace-nowrap",
        TONES[tone].badge,
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", TONES[tone].dot)} />
      {children}
    </span>
  );
}

export function SentimentWord({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-small">
      <span aria-hidden className={cn("size-2 rounded-full", TONES[tone].dot)} />
      {children}
    </span>
  );
}

export function LanguageTag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-5 items-center rounded-sm border px-1.5 font-mono text-[11px] text-muted-foreground uppercase">
      {children}
    </span>
  );
}

/** A timestamp that looks like the app's "jump to" link. */
export function TimeLink({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <span className="timestamp text-primary!" title={label}>
      {children}
    </span>
  );
}

type EvidenceFactProps = {
  fact: ReactNode;
  quote: string;
  quoteLang: string;
  time: string;
  /** Optional caption before the timestamp (e.g. owner, "Decision"). */
  caption?: ReactNode;
  size?: "sm" | "md" | "lg";
  className?: string;
};

/** Explicit fact with evidence (§6.10): plain fact + green evidence rule + quote + timestamp. */
export function EvidenceFact({ fact, quote, quoteLang, time, caption, size = "sm", className }: EvidenceFactProps) {
  return (
    <div className={cn("space-y-2", size === "lg" && "space-y-4", className)}>
      <p
        className={cn(
          "text-foreground",
          size === "sm" && "text-small",
          size === "md" && "text-body",
          size === "lg" && "font-display text-[1.625rem] leading-[1.25] tracking-[-0.01em] md:text-[2rem]",
        )}
      >
        {fact}
      </p>
      <figure className={cn("border-l-2 border-evidence", size === "lg" ? "pl-4" : "pl-3")}>
        <blockquote
          lang={quoteLang}
          className={cn("text-muted-foreground italic", size === "lg" ? "text-body-lg" : "text-small")}
        >
          “{quote}”
        </blockquote>
        <figcaption className="mt-1 flex items-center gap-2 text-caption text-muted-foreground">
          {caption ? <span>{caption}</span> : null}
          <TimeLink>{time}</TimeLink>
        </figcaption>
      </figure>
    </div>
  );
}

/** AI suggestion (§6.10): dashed ochre, tinted, labelled, no quote, no timestamp. */
export function SuggestionBlock({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-lg border border-dashed border-suggestion/50 bg-suggestion-subtle/60 p-3", className)}>
      <p className="mb-1.5 inline-flex items-center gap-1.5 text-caption font-medium text-suggestion-fg">
        <Lightbulb className="size-3.5" aria-hidden />
        {label}
      </p>
      <p className="text-small text-foreground">{children}</p>
    </div>
  );
}

/** Inert checkbox look-alike. */
export function StaticCheck({ checked }: { checked?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[4px] border",
        checked ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card",
      )}
    >
      {checked ? <Check className="size-3" strokeWidth={2.5} /> : null}
    </span>
  );
}

type ActionRowProps = {
  title: string;
  done?: boolean;
  doneLabel?: string;
  owner?: string;
  due?: string;
  time?: string;
  dense?: boolean;
};

export function ActionRow({ title, done, doneLabel, owner, due, time, dense }: ActionRowProps) {
  return (
    <li className={cn("flex items-start gap-3", dense ? "py-2" : "px-4 py-3")}>
      <StaticCheck checked={done} />
      <div className="min-w-0 flex-1">
        <p className={cn(dense ? "text-small" : "text-body", done && "text-muted-foreground line-through")}>
          {title}
          {done && doneLabel ? <span className="sr-only"> ({doneLabel})</span> : null}
        </p>
        {owner || due || time ? (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-caption text-muted-foreground">
            {owner ? <span>{owner}</span> : null}
            {due ? <span>{due}</span> : null}
            {time ? <TimeLink>{time}</TimeLink> : null}
          </p>
        ) : null}
      </div>
    </li>
  );
}

type TranscriptRowProps = {
  time: string;
  lang: string;
  active?: boolean;
  children: ReactNode;
};

/** Transcript segment (§6.9). No speaker names: Speaklyt does not diarize yet. */
export function TranscriptRow({ time, lang, active, children }: TranscriptRowProps) {
  return (
    <li
      data-active={active || undefined}
      className={cn(
        "grid grid-cols-[56px_minmax(0,1fr)] gap-x-3 px-4 py-3 md:grid-cols-[64px_minmax(0,1fr)]",
        active && "bg-brand-subtle/60 shadow-[inset_2px_0_0_var(--primary)]",
      )}
    >
      <span className={cn("timestamp pt-1", active && "text-primary!")}>{time}</span>
      <p lang={lang} className="text-small leading-6 text-foreground md:text-body md:leading-7">
        {children}
      </p>
    </li>
  );
}

/** Small section heading inside preview panels: title + optional count. */
export function PanelHeading({ children, count }: { children: ReactNode; count?: number | string }) {
  return (
    <p className="flex items-baseline gap-2 text-h4 font-semibold">
      {children}
      {count !== undefined ? <span className="timestamp font-normal">{count}</span> : null}
    </p>
  );
}
