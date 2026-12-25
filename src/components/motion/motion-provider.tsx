"use client";

import { MotionConfig } from "motion/react";

/** Motion animations follow the visitor's operating-system reduced-motion setting. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
