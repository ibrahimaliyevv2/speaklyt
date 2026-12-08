"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { SectionHeading } from "./section-heading";

const LANGS = ["az", "en", "tr", "ru"] as const;
type Lang = (typeof LANGS)[number];

export function LanguagesSection() {
  const t = useTranslations("marketing.languages");
  const [active, setActive] = useState<Lang>("az");
  const tabs = useRef<Record<Lang, HTMLButtonElement | null>>({ az: null, en: null, tr: null, ru: null });

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = LANGS.indexOf(active);
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? LANGS[(i + 1) % LANGS.length]
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? LANGS[(i - 1 + LANGS.length) % LANGS.length]
          : e.key === "Home"
            ? LANGS[0]
            : e.key === "End"
              ? LANGS[LANGS.length - 1]
              : null;
    if (!next) return;
    e.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  };

  return (
    <section id="languages" aria-labelledby="languages-title" className="scroll-mt-20 border-t py-24 md:py-32">
      <div className="container-page">
        <SectionHeading id="languages-title" eyebrow={t("eyebrow")} title={t("title")} body={t("body")} />

        <div className="mt-14 grid gap-10 md:mt-16 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-4">
            <div
              role="tablist"
              aria-label={t("tablistLabel")}
              aria-orientation="horizontal"
              onKeyDown={onKeyDown}
              className="flex flex-wrap gap-2"
            >
              {LANGS.map((lang) => {
                const selected = lang === active;
                return (
                  <button
                    key={lang}
                    ref={(el) => {
                      tabs.current[lang] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`lang-tab-${lang}`}
                    aria-selected={selected}
                    aria-controls="lang-panel"
                    tabIndex={selected ? 0 : -1}
                    lang={lang}
                    onClick={() => setActive(lang)}
                    className={cn(
                      "focus-ring inline-flex h-9 items-center rounded-full border px-4 text-small font-medium transition-colors duration-150 ease-standard",
                      selected
                        ? "border-foreground bg-foreground text-background"
                        : "border-border-strong bg-transparent text-foreground hover:bg-accent",
                    )}
                  >
                    {t(`names.${lang}`)}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            role="tabpanel"
            id="lang-panel"
            aria-labelledby={`lang-tab-${active}`}
            className="lg:col-span-8"
          >
            <figure key={active} className="animate-in duration-200 fade-in-0">
              <blockquote
                lang={active}
                className="font-display text-[1.625rem] leading-[1.3] font-normal tracking-[-0.01em] text-foreground md:text-[2.25rem] md:leading-[1.25]"
              >
                “{t(`samples.${active}`)}”
              </blockquote>
              <figcaption className="mt-5 flex items-center gap-3 text-small text-muted-foreground">
                <span className="timestamp text-primary!">{t("timestamp")}</span>
                <span aria-hidden className="h-px w-6 bg-border-strong" />
                <span>{t("sampleCaption")}</span>
              </figcaption>
            </figure>
          </div>
        </div>

        <dl className="mt-16 grid gap-8 border-t pt-10 md:grid-cols-3 md:gap-10">
          {(["detect", "summary", "quality"] as const).map((k) => (
            <div key={k} className="space-y-2">
              <dt className="text-h4 font-medium">{t(`points.${k}.title`)}</dt>
              <dd className="max-w-[44ch] text-small text-muted-foreground">{t(`points.${k}.body`)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
