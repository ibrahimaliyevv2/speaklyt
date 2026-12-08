import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Reveal } from "./reveal";

type SectionHeadingProps = {
  id: string;
  eyebrow: string;
  title: ReactNode;
  body?: ReactNode;
  className?: string;
  /** Tone for the privacy band (inverted colours). */
  inverted?: boolean;
};

export function SectionHeading({ id, eyebrow, title, body, className, inverted }: SectionHeadingProps) {
  return (
    <Reveal as="header" className={cn("max-w-2xl space-y-4", className)}>
      <p className={cn("eyebrow", inverted && "text-background/70 dark:text-muted-foreground")}>{eyebrow}</p>
      <h2 id={id} className="font-display text-display font-normal">
        {title}
      </h2>
      {body ? (
        <p
          className={cn(
            "max-w-[60ch] text-body-lg",
            inverted ? "text-background/75 dark:text-muted-foreground" : "text-muted-foreground",
          )}
        >
          {body}
        </p>
      ) : null}
    </Reveal>
  );
}
