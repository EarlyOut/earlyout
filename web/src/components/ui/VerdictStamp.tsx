"use client";

import { motion, useReducedMotion } from "motion/react";
import type { Verdict } from "@/lib/types";
import { cn } from "@/lib/utils";

const TONE: Record<Verdict, string> = {
  BUY: "text-buy",
  REFUSE: "text-refuse",
  HALT: "text-halt",
};

/// The verdict as a status pill on the quote. The word is always written,
/// never colour alone; the reason sits in the title for pointer users and
/// is spoken by screen readers.
export function VerdictStamp({ verdict, reason, animate = true, className }: { verdict: Verdict; reason?: string; animate?: boolean; className?: string }) {
  // Reduced motion only shortens the transition: the starting style stays the
  // same as the server render, so hydration matches.
  const reduce = useReducedMotion();
  return (
    <motion.span
      key={verdict}
      role="status"
      aria-label={reason ? `${verdict}: ${reason}` : verdict}
      title={reason}
      className={cn(
        "chip-status select-none font-semibold tracking-[0.02em]",
        TONE[verdict],
        className,
      )}
      initial={animate ? { opacity: 0, scale: 0.9 } : false}
      animate={{ opacity: 1, scale: 1 }}
      transition={reduce ? { duration: 0 } : { duration: 0.26, ease: [0.23, 1, 0.32, 1] }}
    >
      {verdict}
    </motion.span>
  );
}
