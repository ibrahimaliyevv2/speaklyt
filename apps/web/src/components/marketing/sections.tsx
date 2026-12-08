import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  ArrowRight,
  Circle,
  CircleCheck,
  FileDown,
  Languages,
  Lightbulb,
  ListChecks,
  Search,
  Activity,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Waveform } from "@/components/brand/waveform";
import { cn } from "@/lib/utils";
import { SectionHeading } from "./section-heading";
import { WorkspacePreview } from "./workspace-preview";
import { ActionRow, EvidenceFact, PanelHeading, SuggestionBlock } from "./preview-kit";

/* ───────────────────────── Workspace (deeper look) ───────────────────────── */

export async function WorkspaceSection() {
  const t = await getTranslations("marketing.workspace");
  return (
    <section aria-labelledby="workspace-title" className="border-t py-24 md:py-32">
      <div className="container-page grid gap-12 lg:grid-cols-12 lg:gap-10">
        <div className="lg:sticky lg:top-28 lg:col-span-4 lg:self-start">
          <SectionHeading id="workspace-title" eyebrow={t("eyebrow")} title={t("title")} body={t("body")} />
        </div>
        <div className="lg:col-span-8">
          <WorkspacePreview />
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────────── How it works ─────────────────────────────── */

function Spinner() {
  // Static ring under reduced motion (global CSS stops the animation).
  return (
    <span
      aria-hidden
      className="block size-4 rounded-full border-2 border-info border-t-transparent motion-safe:animate-spin"
    />
  );
}

export async function HowItWorks() {
  const t = await getTranslations("marketing.how");

  const steps = [
    {
      key: "upload",
      artifact: (
        <div className="space-y-2.5 rounded-lg border bg-card p-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate text-small font-medium">{t("steps.upload.fileName")}</p>
            <span className="timestamp shrink-0">{t("steps.upload.fileMeta")}</span>
          </div>
          <Waveform bars={36} seed="q1-planning.m4a" height={20} />
          <div className="space-y-1">
            <div className="h-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full w-[72%] rounded-full bg-primary" />
            </div>
            <p className="timestamp">{t("steps.upload.progress")}</p>
          </div>
        </div>
      ),
    },
    {
      key: "transcribe",
      artifact: (
        <ul className="space-y-2.5 rounded-lg border bg-card p-3 text-small">
          <li className="flex items-center gap-2">
            <CircleCheck className="size-4 text-success" aria-hidden />
            <span>{t("steps.transcribe.stage1")}</span>
          </li>
          <li className="space-y-1.5">
            <span className="flex items-center gap-2 font-medium">
              <Spinner />
              {t("steps.transcribe.stage2")}
            </span>
            <span className="block h-1 overflow-hidden rounded-full bg-muted">
              <span className="block h-full w-[62%] rounded-full bg-info" />
            </span>
          </li>
        </ul>
      ),
    },
    {
      key: "analyze",
      artifact: (
        <ul className="space-y-2.5 rounded-lg border bg-card p-3 text-small">
          <li className="flex items-center gap-2 font-medium">
            <Spinner />
            {t("steps.analyze.stage3")}
          </li>
          <li className="flex items-center gap-2 text-muted-foreground">
            <Circle className="size-4 text-subtle-foreground" aria-hidden />
            {t("steps.analyze.stage4")}
          </li>
        </ul>
      ),
    },
    {
      key: "act",
      artifact: (
        <ul className="rounded-lg border bg-card px-3 py-1">
          <ActionRow dense title={t("steps.act.item1")} />
          <ActionRow dense done title={t("steps.act.item2")} />
        </ul>
      ),
    },
  ] as const;

  return (
    <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-20 py-24 md:py-32">
      <div className="container-page space-y-14">
        <SectionHeading id="how-title" eyebrow={t("eyebrow")} title={t("title")} />
        <ol className="grid gap-px border-y bg-border md:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, i) => (
            <li key={step.key} className="flex flex-col gap-6 bg-background py-8 md:px-6 lg:first:pl-0 lg:last:pr-0">
              <div className="space-y-2">
                <p className="timestamp">
                  <span className="sr-only">{t("stepLabel", { n: i + 1 })} </span>
                  <span aria-hidden>{String(i + 1).padStart(2, "0")}</span>
                </p>
                <h3 className="text-h3 font-semibold">{t(`steps.${step.key}.title`)}</h3>
                <p className="text-small text-muted-foreground">{t(`steps.${step.key}.body`)}</p>
              </div>
              <div aria-hidden className="mt-auto">
                {step.artifact}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ─────────────────────────────── Features ───────────────────────────────── */

export async function Features() {
  const t = await getTranslations("marketing.features");
  const list = [
    { key: "summaries", Icon: Languages },
    { key: "search", Icon: Search },
    { key: "actions", Icon: ListChecks },
    { key: "sentiment", Icon: Activity },
    { key: "suggestions", Icon: Lightbulb },
    { key: "exports", Icon: FileDown },
  ] as const;

  return (
    <section id="features" aria-labelledby="features-title" className="scroll-mt-20 border-t py-24 md:py-32">
      <div className="container-page">
        <SectionHeading id="features-title" eyebrow={t("eyebrow")} title={t("title")} />

        {/* 1 · Spotlight: text left, evidence right */}
        <div className="mt-16 grid items-center gap-10 md:mt-20 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-5 lg:col-span-5">
            <h3 className="text-h2 font-semibold">{t("evidence.title")}</h3>
            <p className="max-w-[52ch] text-body-lg text-muted-foreground">{t("evidence.body")}</p>
            <ul className="space-y-2 text-body">
              {(["point1", "point2", "point3"] as const).map((k) => (
                <li key={k} className="flex gap-3">
                  <span aria-hidden className="mt-[0.7rem] h-px w-4 shrink-0 bg-primary" />
                  {t(`evidence.${k}`)}
                </li>
              ))}
            </ul>
          </div>
          <div aria-hidden className="rounded-xl bg-surface-sunken p-6 sm:p-10 lg:col-span-7 lg:p-14">
            <EvidenceFact
              size="lg"
              fact={t("evidence.fact")}
              quote={t("evidence.quote")}
              quoteLang="az"
              time="22:47"
              caption={t("evidence.caption")}
            />
          </div>
        </div>

        {/* 2 · Reverse spotlight: sales panel left, text right */}
        <div className="mt-20 grid items-start gap-10 md:mt-28 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-5 lg:order-2 lg:col-span-5 lg:col-start-8 lg:pt-6">
            <h3 className="text-h2 font-semibold">{t("sales.title")}</h3>
            <p className="max-w-[52ch] text-body-lg text-muted-foreground">{t("sales.body")}</p>
          </div>
          <div aria-hidden className="overflow-hidden rounded-xl border bg-card lg:order-1 lg:col-span-7">
            <div className="flex items-center justify-between gap-3 border-b bg-surface-sunken px-4 py-2.5">
              <p className="truncate text-small font-medium">{t("sales.callTitle")}</p>
            </div>
            <div className="space-y-5 p-5 md:p-6">
              <PanelHeading>{t("sales.panelTitle")}</PanelHeading>
              <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
                <SalesBlock label={t("sales.objections")}>
                  <EvidenceFact fact={t("sales.objection")} quote={t("sales.objectionQuote")} quoteLang="az" time="09:12" />
                </SalesBlock>
                <SalesBlock label={t("sales.intent")}>
                  <EvidenceFact
                    fact={
                      <>
                        <span className="mr-2 inline-flex items-center gap-1.5 font-medium">
                          <span className="size-2 rounded-full bg-warning" />
                          {t("sales.intentValue")}
                        </span>
                        {t("sales.intentNote")}
                      </>
                    }
                    quote={t("sales.intentQuote")}
                    quoteLang="az"
                    time="31:05"
                  />
                </SalesBlock>
                <SalesBlock label={t("sales.pricing")}>
                  <EvidenceFact fact={t("sales.pricingValue")} quote={t("sales.pricingQuote")} quoteLang="az" time="18:40" />
                </SalesBlock>
                <SalesBlock label={t("sales.unanswered")}>
                  <EvidenceFact
                    fact={t("sales.unansweredValue")}
                    quote={t("sales.unansweredQuote")}
                    quoteLang="az"
                    time="27:16"
                  />
                </SalesBlock>
              </div>
              <SuggestionBlock label={t("sales.suggestionLabel")}>{t("sales.suggestion")}</SuggestionBlock>
            </div>
          </div>
        </div>

        {/* 3 · Compact list */}
        <ul className="mt-20 grid gap-x-10 gap-y-10 border-t pt-14 sm:grid-cols-2 md:mt-28 lg:grid-cols-3">
          {list.map(({ key, Icon }) => (
            <li key={key} className="space-y-1.5">
              <h3 className="flex items-center gap-2 text-h4 font-medium">
                <Icon className="size-4 shrink-0 text-primary" strokeWidth={1.75} aria-hidden />
                {t(`list.${key}.title`)}
              </h3>
              <p className="max-w-[40ch] text-small text-muted-foreground">{t(`list.${key}.body`)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function SalesBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-caption font-medium text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

/* ─────────────────────────────── Use cases ──────────────────────────────── */

export async function UseCases() {
  const t = await getTranslations("marketing.useCases");
  const rows = ["teams", "consultants", "sales", "research"] as const;
  return (
    <section aria-labelledby="usecases-title" className="py-24 md:py-32">
      <div className="container-page space-y-14">
        <SectionHeading id="usecases-title" eyebrow={t("eyebrow")} title={t("title")} />
        <div>
          <div
            aria-hidden
            className="hidden gap-8 pb-3 text-caption text-muted-foreground md:grid md:grid-cols-[200px_1fr_1fr]"
          >
            <span>{t("columns.who")}</span>
            <span>{t("columns.problem")}</span>
            <span>{t("columns.gives")}</span>
          </div>
          <ul className="divide-y border-y">
            {rows.map((k) => (
              <li key={k} className="grid gap-2 py-6 md:grid-cols-[200px_1fr_1fr] md:gap-8">
                <h3 className="text-h4 font-medium">{t(`rows.${k}.role`)}</h3>
                <p className="text-body text-muted-foreground">
                  <span className="sr-only">{t("columns.problem")}: </span>
                  {t(`rows.${k}.problem`)}
                </p>
                <p className="text-body text-foreground">
                  <span className="sr-only">{t("columns.gives")}: </span>
                  {t(`rows.${k}.gives`)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ──────────────────────────── Privacy & local AI ────────────────────────── */

export async function Privacy() {
  const t = await getTranslations("marketing.privacy");
  const specs = ["transcription", "analysis", "storage", "apis", "deletion"] as const;
  return (
    <section
      id="privacy"
      aria-labelledby="privacy-title"
      className="scroll-mt-16 bg-foreground py-24 text-background md:py-32 dark:bg-card dark:text-foreground"
    >
      <div className="container-page grid gap-14 lg:grid-cols-2 lg:gap-16">
        <div className="space-y-8">
          <SectionHeading inverted id="privacy-title" eyebrow={t("eyebrow")} title={t("title")} body={t("body")} />
          <p className="max-w-[56ch] border-l-2 border-background/25 pl-4 text-small text-background/75 dark:border-border-strong dark:text-muted-foreground">
            {t("caveat")}
          </p>
        </div>
        <dl aria-label={t("specLabel")} className="divide-y divide-background/15 self-end border-y border-background/15 dark:divide-border dark:border-border">
          {specs.map((k) => (
            <div key={k} className="grid gap-1 py-4 sm:grid-cols-[160px_1fr] sm:gap-6">
              <dt className="font-mono text-caption tracking-wide text-background/65 uppercase dark:text-muted-foreground">
                {t(`specs.${k}.label`)}
              </dt>
              <dd className="text-body">{t(`specs.${k}.value`)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/* ─────────────────────────────────── FAQ ────────────────────────────────── */

export async function Faq() {
  const t = await getTranslations("marketing.faq");
  const items = ["azerbaijani", "hardware", "formats", "speakers", "retention", "exports", "cloud", "languages"] as const;
  return (
    <section id="faq" aria-labelledby="faq-title" className="scroll-mt-20 py-24 md:py-32">
      <div className="container-page grid gap-12 lg:grid-cols-[1fr_2fr] lg:gap-16">
        <div className="space-y-5 lg:sticky lg:top-28 lg:self-start">
          <SectionHeading id="faq-title" eyebrow={t("eyebrow")} title={t("title")} />
          <p className="max-w-[40ch] text-small text-muted-foreground">{t("contact")}</p>
        </div>
        <div className="divide-y border-y">
          {items.map((k) => (
            <details key={k} className="group">
              <summary
                className={cn(
                  "focus-ring flex cursor-pointer list-none items-start justify-between gap-6 rounded-sm py-5",
                  "[&::-webkit-details-marker]:hidden hover:text-primary",
                )}
              >
                <h3 className="text-h3 font-medium">{t(`items.${k}.q`)}</h3>
                <PlusIcon />
              </summary>
              <p className="max-w-[60ch] pb-6 text-body text-muted-foreground">{t(`items.${k}.a`)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function PlusIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-standard group-open:rotate-45"
    >
      <path d="M8 2.5v11M2.5 8h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/* ─────────────────────────────── Final CTA ──────────────────────────────── */

export async function FinalCta() {
  const t = await getTranslations("marketing.finalCta");
  return (
    <section aria-labelledby="cta-title" className="pb-24 md:pb-32">
      <div className="container-page">
        <div className="grid gap-8 border-t pt-20 md:pt-24 lg:grid-cols-12 lg:items-end">
          <h2 id="cta-title" className="font-display text-display font-normal lg:col-span-8">
            {t("title")}
          </h2>
          <div className="space-y-5 lg:col-span-4 lg:pb-2">
            <p className="max-w-[40ch] text-body text-muted-foreground">{t("body")}</p>
            <Button asChild size="lg" className="h-11 px-5 text-[0.9375rem] hover:bg-primary/90">
              <Link href="/register">
                {t("cta")}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
