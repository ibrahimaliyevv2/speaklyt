"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Download, Search } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ActionRow,
  EvidenceFact,
  PanelHeading,
  SentimentWord,
  StatusPill,
  SuggestionBlock,
  TranscriptRow,
} from "./preview-kit";

const mark = (chunks: ReactNode) => <mark>{chunks}</mark>;

/** Sentiment timeline: 4px segments, coloured by the sentiment mapping (§2.3). */
const SENTIMENT = [
  { w: 18, c: "bg-neutral" },
  { w: 30, c: "bg-warning" },
  { w: 14, c: "bg-warning" },
  { w: 12, c: "bg-neutral" },
  { w: 26, c: "bg-success" },
] as const;

/**
 * Deeper look at the meeting workspace. The tabs are real (keyboard and screen
 * reader friendly); the content inside them is a static sample meeting.
 */
export function WorkspacePreview() {
  const t = useTranslations("marketing.workspace");
  const s = useTranslations("marketing.sample");

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-surface-sunken px-4 py-2.5">
        <p className="min-w-0 truncate text-small font-medium">{s("title")}</p>
        <StatusPill tone="success">{s("ready")}</StatusPill>
        <span className="ml-auto rounded-sm border border-dashed border-border-strong px-1.5 text-caption text-muted-foreground">
          {s("label")}
        </span>
      </div>

      <Tabs defaultValue="overview" className="gap-0">
        <div className="scrollbar-thin overflow-x-auto border-b px-4">
          <TabsList variant="line" aria-label={t("tabsLabel")} className="h-11! justify-start gap-5 px-0">
            <TabsTrigger value="overview" className="flex-none px-0 text-small">
              {t("tabs.overview")}
            </TabsTrigger>
            <TabsTrigger value="transcript" className="flex-none px-0 text-small">
              {t("tabs.transcript")}
            </TabsTrigger>
            <TabsTrigger value="insights" className="flex-none px-0 text-small">
              {t("tabs.insights")}
            </TabsTrigger>
            <TabsTrigger value="actions" className="flex-none px-0 text-small">
              {t("tabs.actions")}
            </TabsTrigger>
          </TabsList>
        </div>

        <div className="min-h-[30rem] md:min-h-[26rem]">
          <TabsContent value="overview" className="data-[state=active]:animate-in data-[state=active]:fade-in-0">
            <Overview />
          </TabsContent>
          <TabsContent value="transcript" className="data-[state=active]:animate-in data-[state=active]:fade-in-0">
            <Transcript />
          </TabsContent>
          <TabsContent value="insights" className="data-[state=active]:animate-in data-[state=active]:fade-in-0">
            <Insights />
          </TabsContent>
          <TabsContent value="actions" className="data-[state=active]:animate-in data-[state=active]:fade-in-0">
            <Actions />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

function Overview() {
  const t = useTranslations("marketing.workspace.overview");
  const s = useTranslations("marketing.sample");
  const rows = [
    [t("duration"), <span key="d" className="font-mono tabular-nums">{s("duration")}</span>],
    [t("languages"), t("languagesValue")],
    [t("summaryLanguage"), t("summaryLanguageValue")],
    [t("model"), t("modelValue")],
  ] as const;

  return (
    <div className="grid gap-8 p-5 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] md:p-6">
      <div className="space-y-6">
        <div className="space-y-2">
          <PanelHeading>{t("summaryTitle")}</PanelHeading>
          <p className="max-w-[60ch] text-body text-foreground">{t("summary")}</p>
        </div>
        <div className="space-y-3 border-t pt-5">
          <PanelHeading count={1}>{s("decisionTitle")}</PanelHeading>
          <EvidenceFact size="md" fact={s("decision")} quote={s("quoteDecision")} quoteLang="en" time="13:40" />
        </div>
      </div>
      <div className="space-y-6">
        <dl className="divide-y rounded-lg border">
          {rows.map(([label, value]) => (
            <div key={String(label)} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
              <dt className="text-small text-muted-foreground">{label}</dt>
              <dd className="text-right text-small text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-2">
          <p className="text-small font-medium">{t("topicsTitle")}</p>
          <ul className="flex flex-wrap gap-2">
            {(["t1", "t2", "t3", "t4"] as const).map((k) => (
              <li
                key={k}
                className="inline-flex h-7 items-center rounded-md border bg-background px-2.5 text-small text-foreground"
              >
                {t(`topics.${k}`)}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function Transcript() {
  const t = useTranslations("marketing.workspace.transcript");
  const s = useTranslations("marketing.sample");
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2.5">
        <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border bg-background px-2.5">
          <Search className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
          <span className="sr-only">{t("searchLabel")}: </span>
          <span className="truncate text-small">{s("searchQuery")}</span>
          <span className="timestamp ml-auto shrink-0">{s("searchCount")}</span>
        </div>
        <div className="flex items-center gap-1.5 text-caption text-muted-foreground">
          <Download className="size-3.5 text-subtle-foreground" aria-hidden />
          <span>{t("exports")}</span>
          {["TXT", "PDF", "JSON"].map((f) => (
            <span key={f} className="rounded-sm border px-1.5 font-mono text-[11px]">
              {f}
            </span>
          ))}
        </div>
      </div>
      <ol className="divide-y divide-border/60">
        <TranscriptRow time="12:58" lang="az">
          {s.rich("transcript.s1", { mark })}
        </TranscriptRow>
        <TranscriptRow time="13:40" lang="en">
          {s("transcript.s2")}
        </TranscriptRow>
        <TranscriptRow time="14:32" lang="az" active>
          {s("transcript.s3")}
        </TranscriptRow>
        <TranscriptRow time="15:10" lang="az">
          {s("transcript.s4")}
        </TranscriptRow>
        <TranscriptRow time="15:31" lang="en">
          {s("transcript.s5")}
        </TranscriptRow>
        <TranscriptRow time="16:05" lang="az">
          {t("s6")}
        </TranscriptRow>
        <TranscriptRow time="16:12" lang="en">
          {t("s7")}
        </TranscriptRow>
      </ol>
    </div>
  );
}

function Insights() {
  const t = useTranslations("marketing.workspace.insights");
  const tr = useTranslations("marketing.workspace.transcript");
  const s = useTranslations("marketing.sample");
  return (
    <div className="grid gap-8 p-5 md:grid-cols-2 md:p-6">
      <div className="space-y-6">
        <div className="space-y-3">
          <PanelHeading>{t("sentimentTitle")}</PanelHeading>
          <div aria-hidden className="flex h-1 w-full gap-0.5 overflow-hidden rounded-full">
            {SENTIMENT.map((seg, i) => (
              <span key={i} className={seg.c} style={{ width: `${seg.w}%` }} />
            ))}
          </div>
          <div className="flex justify-between text-caption text-muted-foreground">
            <span>{t("sentimentStart")}</span>
            <span>{t("sentimentEnd")}</span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <SentimentWord tone="warning">{t("mixed")}</SentimentWord>
            <SentimentWord tone="neutral">{t("neutral")}</SentimentWord>
            <SentimentWord tone="success">{t("positive")}</SentimentWord>
          </div>
          <p className="text-small text-muted-foreground">{t("sentimentSummary")}</p>
        </div>
        <div className="space-y-3 border-t pt-5">
          <PanelHeading count={3}>{t("topicsTitle")}</PanelHeading>
          <ol className="space-y-2">
            {(
              [
                ["moment1", "13:40"],
                ["moment2", "14:32"],
                ["moment3", "15:10"],
              ] as const
            ).map(([k, time]) => (
              <li key={k} className="flex items-baseline gap-3 text-small">
                <span className="timestamp text-primary!">{time}</span>
                <span>{t(k)}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="space-y-6">
        <div className="space-y-3">
          <PanelHeading count={1}>{t("questionsTitle")}</PanelHeading>
          <EvidenceFact fact={t("question1")} quote={tr("s6")} quoteLang="az" time="16:05" />
        </div>
        <div className="space-y-3 border-t pt-5">
          <PanelHeading>{s("suggestionsTitle")}</PanelHeading>
          <SuggestionBlock label={s("suggestionLabel")}>{s("suggestion")}</SuggestionBlock>
        </div>
        <p className="text-caption text-muted-foreground">{s("footnote")}</p>
      </div>
    </div>
  );
}

function Actions() {
  const t = useTranslations("marketing.workspace.actions");
  const s = useTranslations("marketing.sample");
  return (
    <div className="p-5 md:p-6">
      <p className="mb-3 text-small text-muted-foreground">{t("summary")}</p>
      <ul className="divide-y rounded-lg border">
        <ActionRow title={s("action1")} owner={s("action1Owner")} due={s("action1Due")} time="15:10" />
        <ActionRow title={s("action3")} owner={s("action3Owner")} due={s("action3Due")} time="14:32" />
        <ActionRow title={s("action2")} owner={s("action2Owner")} done doneLabel={s("done")} time="15:10" />
      </ul>
    </div>
  );
}
