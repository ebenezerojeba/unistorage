/**
 * One place for motion. Durations, curves and variants used by Motion
 * (React interactions) and GSAP (landing-page storytelling).
 *
 * Rules:
 *  - Motion explains change (something appeared, moved, or was confirmed). It never decorates.
 *  - Keep it short: interface feedback under 250ms, entrances under 700ms.
 *  - Animate transform and opacity only, so the browser never re-lays out the page.
 *  - Everything respects prefers-reduced-motion (MotionProvider + the CSS rule in globals.css,
 *    and GSAP timelines check `prefersReducedMotion()` before running).
 */
import type { Transition, Variants } from "motion/react";

export const duration = {
  instant: 0.12,
  fast: 0.2,
  base: 0.35,
  slow: 0.6,
  story: 0.9,
} as const;

/** Cubic-bezier curves, mirrored as CSS variables in globals.css. */
export const ease = {
  outQuint: [0.22, 1, 0.36, 1] as const,
  inOutSoft: [0.65, 0, 0.35, 1] as const,
};

/** GSAP uses named eases; these are the closest equivalents to the curves above. */
export const gsapEase = {
  out: "expo.out",
  inOut: "power2.inOut",
  soft: "power3.out",
} as const;

export const spring = {
  /** Buttons, chips, toggles: quick and settled. */
  snappy: { type: "spring", stiffness: 520, damping: 34, mass: 0.7 } satisfies Transition,
  /** Panels, sheets, layout changes. */
  gentle: { type: "spring", stiffness: 260, damping: 30 } satisfies Transition,
};

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: duration.slow, ease: ease.outQuint } },
};

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: duration.base, ease: ease.outQuint } },
};

export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.96 },
  show: { opacity: 1, scale: 1, transition: { duration: duration.base, ease: ease.outQuint } },
};

/** Parent for staggered children (cards, list rows). */
export const stagger = (gap = 0.06, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: gap, delayChildren: delay } },
});

/** Step-to-step movement in multi-step flows; `direction` is 1 (forward) or -1 (back). */
export const stepSlide: Variants = {
  enter: (direction: number) => ({ opacity: 0, x: direction * 28 }),
  center: { opacity: 1, x: 0, transition: { duration: duration.base, ease: ease.outQuint } },
  exit: (direction: number) => ({ opacity: 0, x: direction * -20, transition: { duration: duration.fast, ease: ease.inOutSoft } }),
};

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
