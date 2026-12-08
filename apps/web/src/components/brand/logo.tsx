import type { SVGProps } from "react";
import { cn } from "@/lib/utils";

/**
 * Speaklyt mark: a speech tile (rounded square with one squared corner — the
 * "tail" of a speech bubble) holding three voice bars. Restrained, legible at
 * 16px, and colour-driven by tokens so it adapts to dark mode automatically.
 */

const TILE_PATH = "M8 0H24a8 8 0 0 1 8 8V24a8 8 0 0 1-8 8H0V8a8 8 0 0 1 8-8Z";
const BARS = [
  { x: 8.5, h: 7 },
  { x: 14.5, h: 16 },
  { x: 20.5, h: 10 },
] as const;

type MarkProps = Omit<SVGProps<SVGSVGElement>, "children"> & {
  /** Rendered pixel size (width = height). Default 24. */
  size?: number;
  /** "brand" = green tile, "mono" = currentColor tile (for single-colour contexts). */
  tone?: "brand" | "mono";
  /** Accessible name. Omit when the mark sits next to the visible wordmark. */
  title?: string;
};

export function LogoMark({ size = 24, tone = "brand", title, className, ...props }: MarkProps) {
  const labelled = Boolean(title);
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      role={labelled ? "img" : undefined}
      aria-hidden={labelled ? undefined : true}
      className={cn("shrink-0", className)}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      <path d={TILE_PATH} className={tone === "brand" ? "fill-primary" : "fill-current"} />
      {BARS.map((bar) => (
        <rect
          key={bar.x}
          x={bar.x}
          y={16 - bar.h / 2}
          width={3}
          height={bar.h}
          rx={1.5}
          className={tone === "brand" ? "fill-primary-foreground" : "fill-background"}
        />
      ))}
    </svg>
  );
}

type LogoProps = {
  /** "full" = mark + wordmark, "mark" = mark only, "wordmark" = text only. */
  variant?: "full" | "mark" | "wordmark";
  /** Visual size preset. sm: sidebar/mobile, md: nav, lg: footer/auth. */
  size?: "sm" | "md" | "lg";
  tone?: "brand" | "mono";
  className?: string;
};

const SIZES = {
  sm: { mark: 20, text: "text-[0.9375rem]", gap: "gap-2" },
  md: { mark: 24, text: "text-[1.0625rem]", gap: "gap-2" },
  lg: { mark: 32, text: "text-[1.375rem]", gap: "gap-2.5" },
} as const;

/**
 * Full lock-up. The wordmark is live text (Inter 600, tight tracking, lowercase)
 * so it renders crisply at every size; the root element carries the accessible
 * name "Speaklyt".
 */
export function Logo({ variant = "full", size = "md", tone = "brand", className }: LogoProps) {
  const s = SIZES[size];
  if (variant === "mark") {
    return <LogoMark size={s.mark} tone={tone} title="Speaklyt" className={className} />;
  }
  return (
    <span
      className={cn("inline-flex items-center text-foreground select-none", s.gap, className)}
      aria-label="Speaklyt"
      role="img"
    >
      {variant === "full" ? <LogoMark size={s.mark} tone={tone} /> : null}
      <span
        aria-hidden
        className={cn("font-sans leading-none font-semibold tracking-[-0.035em]", s.text)}
      >
        speaklyt
      </span>
    </span>
  );
}
