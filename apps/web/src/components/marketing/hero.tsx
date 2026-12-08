import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeroPlayer } from "./hero-player";
import { Reveal } from "./reveal";
import {
  ActionRow,
  EvidenceFact,
  LanguageTag,
  PanelHeading,
  StatusPill,
  SuggestionBlock,
  TranscriptRow,
} from "./preview-kit";

const mark = (chunks: ReactNode) => <mark>{chunks}</mark>;

export async function Hero() {
  const t = await getTranslations("marketing.hero");
  const s = await getTranslations("marketing.sample");

  return (
    <section aria-labelledby="hero-title" className="pt-12 pb-20 md:pt-24 md:pb-28">
      <div className="container-page">
        <div className="grid gap-8 md:grid-cols-12 md:gap-x-10">
          <div className="md:col-span-8">
            <p className="eyebrow mb-5 md:mb-6">{t("eyebrow")}</p>
            <h1 id="hero-title" className="font-display text-display-xl font-normal text-foreground">
              {t("titleLead")} <em className="text-primary italic">{t("titleEmphasis")}</em>
            </h1>
          </div>
          <div className="space-y-6 md:col-span-4 md:self-end md:pb-2">
            <p className="max-w-[46ch] text-body-lg text-muted-foreground">{t("subtitle")}</p>
            <div className="flex flex-col gap-3 xs:flex-row xs:flex-wrap md:flex-col lg:flex-row">
              <Button asChild size="lg" className="h-11 px-5 text-[0.9375rem] hover:bg-primary/90">
                <Link href="/register">{t("primaryCta")}</Link>
              </Button>
              <Button asChild size="lg" variant="ghost" className="h-11 px-4 text-[0.9375rem]">
                <a href="#features">
                  {t("secondaryCta")}
                  <ArrowRight aria-hidden />
                </a>
              </Button>
            </div>
            <p className="text-caption text-muted-foreground">{t("trust")}</p>
          </div>
        </div>

        <Reveal as="figure" delay={0.1} className="mt-12 md:mt-20">
          <div role="img" aria-label={s("previewLabel")} className="overflow-hidden rounded-xl border bg-card shadow-lg">
            {/* Title strip */}
            <div className="flex h-11 items-center gap-3 border-b bg-surface-sunken px-4">
              <p className="min-w-0 truncate text-small font-medium">{s("title")}</p>
              <StatusPill tone="success">{s("ready")}</StatusPill>
              <span className="hidden sm:inline-flex">
                <LanguageTag>{s("languages")}</LanguageTag>
              </span>
              <span className="ml-auto hidden rounded-sm border border-dashed border-border-strong px-1.5 text-caption text-muted-foreground xs:inline">
                {s("label")}
              </span>
              <span className="timestamp hidden md:inline">{s("duration")}</span>
            </div>

            {/* Player */}
            <div className="border-b px-4 py-4 md:px-5">
              <HeroPlayer
                current={s("current")}
                duration={s("duration")}
                playLabel={s("play")}
                progress={872 / 2490}
              />
            </div>

            <div className="grid md:grid-cols-[1.35fr_1fr]">
              {/* Transcript: hidden on mobile so the frame stays readable at 375px */}
              <div className="hidden md:block">
                <div className="flex h-11 items-center gap-2 border-b px-4">
                  <Search className="size-4 text-subtle-foreground" />
                  <span className="text-small text-foreground">{s("searchQuery")}</span>
                  <span className="timestamp ml-auto">{s("searchCount")}</span>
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
                </ol>
              </div>

              {/* Insights */}
              <div className="space-y-5 bg-background/50 p-4 md:border-l md:p-5">
                <div className="space-y-3">
                  <PanelHeading count={2}>{s("summaryTitle")}</PanelHeading>
                  <ul className="space-y-4">
                    <li>
                      <EvidenceFact fact={s("fact1")} quote={s("quote1")} quoteLang="az" time="15:10" />
                    </li>
                    <li className="hidden sm:block">
                      <EvidenceFact fact={s("fact2")} quote={s("quote2")} quoteLang="az" time="14:32" />
                    </li>
                  </ul>
                </div>
                <div className="space-y-3 border-t pt-4">
                  <PanelHeading count={1}>{s("decisionTitle")}</PanelHeading>
                  <EvidenceFact fact={s("decision")} quote={s("quoteDecision")} quoteLang="en" time="13:40" />
                </div>
                <div className="space-y-1 border-t pt-4">
                  <PanelHeading count={2}>{s("actionsTitle")}</PanelHeading>
                  <ul>
                    <ActionRow
                      dense
                      title={s("action1")}
                      owner={s("action1Owner")}
                      due={s("action1Due")}
                      time="15:10"
                    />
                    <ActionRow dense done doneLabel={s("done")} title={s("action2")} owner={s("action2Owner")} />
                  </ul>
                </div>
                <div className="space-y-3 border-t pt-4">
                  <PanelHeading>{s("suggestionsTitle")}</PanelHeading>
                  <SuggestionBlock label={s("suggestionLabel")}>{s("suggestion")}</SuggestionBlock>
                </div>
                <p className="text-caption text-muted-foreground">{s("footnote")}</p>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
