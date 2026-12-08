"use client";

import { useEffect, useRef, useState } from "react";
import { animate, useInView, useReducedMotion } from "motion/react";
import { Play } from "lucide-react";
import { Waveform } from "@/components/brand/waveform";

type HeroPlayerProps = {
  current: string;
  duration: string;
  playLabel: string;
  /** Final played fraction, e.g. 14:32 of 41:30. */
  progress: number;
  bars?: number;
  seed?: string;
};

/**
 * The hero's player row. On first view the played part fills from 0 to
 * `progress` over 1.2s (the one allowed long transition); nothing loops and
 * reduced motion shows the final state straight away.
 */
export function HeroPlayer({ current, duration, playLabel, progress, bars = 120, seed = "hero" }: HeroPlayerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReducedMotion();
  const [animated, setAnimated] = useState(0);

  useEffect(() => {
    if (!inView || reduce) return;
    const controls = animate(0, progress, {
      duration: 1.2,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: setAnimated,
    });
    return () => controls.stop();
  }, [inView, reduce, progress]);

  const shown = reduce ? progress : animated;

  return (
    <div ref={ref} className="flex items-center gap-3 md:gap-4">
      <span
        aria-hidden
        title={playLabel}
        className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"
      >
        <Play className="size-4 translate-x-px fill-current" />
      </span>
      {/* Fewer bars on small screens so each bar keeps a readable width. */}
      <Waveform bars={48} seed={seed} height={40} progress={shown} className="min-w-0 flex-1 md:hidden" />
      <Waveform bars={bars} seed={seed} height={44} progress={shown} className="hidden min-w-0 flex-1 md:flex" />
      <span className="timestamp shrink-0">
        <span className="text-foreground">{current}</span> / {duration}
      </span>
    </div>
  );
}
