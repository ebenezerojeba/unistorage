"use client";

import * as React from "react";
import { motion } from "motion/react";
import { fadeUp, stagger } from "@/lib/motion";

/**
 * Fades content up the first time it scrolls into view. Used for section content,
 * so a long page reads in the order it was written. Not used above the fold, so the
 * first screen is never hidden waiting for JavaScript.
 */
export function Reveal({ children, className, delay = 0, as = "div" }: { children: React.ReactNode; className?: string; delay?: number; as?: "div" | "section" | "li" }) {
  const Comp = motion[as];
  return (
    <Comp className={className} initial="hidden" whileInView="show" viewport={{ once: true, margin: "0px 0px -12% 0px" }} variants={fadeUp} transition={{ delay }}>
      {children}
    </Comp>
  );
}

/** A group whose direct `RevealItem` children appear one after another. */
export function RevealGroup({ children, className, gap = 0.07, as = "div" }: { children: React.ReactNode; className?: string; gap?: number; as?: "div" | "ul" }) {
  const Comp = motion[as];
  return (
    <Comp className={className} initial="hidden" whileInView="show" viewport={{ once: true, margin: "0px 0px -10% 0px" }} variants={stagger(gap)}>
      {children}
    </Comp>
  );
}

export function RevealItem({ children, className, as = "div" }: { children: React.ReactNode; className?: string; as?: "div" | "li" }) {
  const Comp = motion[as];
  return (
    <Comp className={className} variants={fadeUp}>
      {children}
    </Comp>
  );
}
