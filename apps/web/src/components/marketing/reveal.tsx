"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

type RevealProps = {
  children: ReactNode;
  className?: string;
  /** Seconds. */
  delay?: number;
  as?: "div" | "header" | "figure";
};

const COMPONENTS = { div: motion.div, header: motion.header, figure: motion.figure } as const;

/**
 * One-time entrance (DESIGN_SYSTEM §9): opacity 0→1, y 8px→0, 400ms, once.
 * Only for section headings and the hero preview. Under reduced motion the
 * transition is instant (same markup on server and client, so no hydration
 * mismatch).
 */
export function Reveal({ children, className, delay = 0, as = "div" }: RevealProps) {
  const reduce = useReducedMotion();
  const Comp = COMPONENTS[as];

  return (
    <Comp
      className={className}
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -8% 0px" }}
      transition={reduce ? { duration: 0 } : { duration: 0.4, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </Comp>
  );
}
