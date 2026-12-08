"use client";

import { useMemo, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/utils";

/**
 * Deterministic waveform bars.
 *
 * - Pass `data` (amplitudes 0..1, any length — resampled by peak) for real audio
 *   peaks, or a `seed` to get a stable, speech-like decorative waveform (same
 *   seed → same bars on server and client, so no hydration mismatch).
 * - `progress` (0..1) colours played bars with `--waveform-played`.
 * - `animated` makes bars "breathe" (processing / live states). Disabled
 *   automatically under prefers-reduced-motion (CSS).
 * - `onSeek` turns it into an accessible slider (pointer + keyboard).
 */
export type WaveformProps = {
  /** Number of bars. Default 64. */
  bars?: number;
  /** Seed for generated bars (ignored when `data` is given). */
  seed?: string | number;
  /** Real amplitudes in 0..1. */
  data?: readonly number[];
  /** Height in px. Default 40. */
  height?: number;
  /** Gap between bars in px. Default 2. */
  gap?: number;
  /** Played fraction 0..1. */
  progress?: number;
  /** Gentle idle animation (processing / recording). */
  animated?: boolean;
  /** Vertical alignment of bars. Default "center". */
  align?: "center" | "bottom";
  /** Makes the waveform a seek slider. Receives a fraction 0..1. */
  onSeek?: (fraction: number) => void;
  /** Accessible label (required for meaningful use; decorative otherwise). */
  label?: string;
  /** Human-readable value for screen readers, e.g. "02:14 of 41:30". */
  valueText?: string;
  className?: string;
  /** Extra classes for unplayed bars (default bg-waveform). */
  barClassName?: string;
  /** Extra classes for played bars (default bg-waveform-played). */
  playedBarClassName?: string;
};

function hashSeed(seed: string | number): number {
  const str = String(seed);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Speech-like amplitudes: smoothed bursts with short pauses between phrases. */
export function generateWaveform(count: number, seed: string | number = "speaklyt"): number[] {
  const rand = mulberry32(hashSeed(seed));
  const out: number[] = [];
  let prev = 0.4;
  let pause = 0;
  let phrase = 0.55 + rand() * 0.45;
  for (let i = 0; i < count; i++) {
    if (pause > 0) {
      pause--;
      prev = 0.06 + rand() * 0.06;
      out.push(prev);
      continue;
    }
    if (rand() < 0.07) {
      pause = 1 + Math.floor(rand() * 2);
      phrase = 0.5 + rand() * 0.5;
    }
    const target = (0.15 + rand() * 0.85) * phrase;
    prev = prev * 0.45 + target * 0.55;
    out.push(prev);
  }
  const max = Math.max(...out, 0.01);
  return out.map((v) => Math.min(1, Math.max(0.06, v / max)));
}

function resample(data: readonly number[], count: number): number[] {
  if (data.length === 0) return Array.from({ length: count }, () => 0.06);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const start = Math.floor((i * data.length) / count);
    const end = Math.max(start + 1, Math.floor(((i + 1) * data.length) / count));
    let peak = 0;
    for (let j = start; j < end && j < data.length; j++) peak = Math.max(peak, data[j] ?? 0);
    out.push(Math.min(1, Math.max(0.06, peak)));
  }
  return out;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function Waveform({
  bars = 64,
  seed = "speaklyt",
  data,
  height = 40,
  gap = 2,
  progress,
  animated = false,
  align = "center",
  onSeek,
  label,
  valueText,
  className,
  barClassName,
  playedBarClassName,
}: WaveformProps) {
  const amplitudes = useMemo(
    () => (data ? resample(data, bars) : generateWaveform(bars, seed)),
    [data, bars, seed],
  );
  const played = progress === undefined ? -1 : clamp01(progress) * bars;
  const interactive = typeof onSeek === "function";

  const seekFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (!onSeek) return;
    const rect = e.currentTarget.getBoundingClientRect();
    onSeek(clamp01((e.clientX - rect.left) / rect.width));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!onSeek) return;
    const current = clamp01(progress ?? 0);
    const step = e.shiftKey ? 0.1 : 0.02;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? current + step
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? current - step
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? 1
              : null;
    if (next === null) return;
    e.preventDefault();
    onSeek(clamp01(next));
  };

  const a11y = interactive
    ? {
        role: "slider",
        tabIndex: 0,
        "aria-label": label ?? "Seek",
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": Math.round(clamp01(progress ?? 0) * 100),
        "aria-valuetext": valueText,
        onPointerDown: seekFromPointer,
        onKeyDown,
      }
    : label
      ? { role: "img", "aria-label": label }
      : { "aria-hidden": true as const };

  return (
    <div
      {...a11y}
      data-slot="waveform"
      className={cn(
        "relative flex w-full select-none",
        align === "center" ? "items-center" : "items-end",
        interactive && "focus-ring cursor-pointer rounded-sm touch-none",
        className,
      )}
      style={{ height, gap } as CSSProperties}
    >
      {amplitudes.map((amp, i) => {
        const isPlayed = i < played;
        return (
          <span
            key={i}
            className={cn(
              "min-w-px flex-1 rounded-full transition-colors duration-150",
              isPlayed ? cn("bg-waveform-played", playedBarClassName) : cn("bg-waveform", barClassName),
              animated && "origin-center animate-wave motion-reduce:animate-none",
              animated && align === "bottom" && "origin-bottom",
            )}
            style={{
              height: `${(amp * 100).toFixed(2)}%`,
              animationDelay: animated ? `${-((i * 137) % 1600)}ms` : undefined,
            }}
          />
        );
      })}
    </div>
  );
}
