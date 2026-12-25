"use client";

import * as React from "react";
import { gsapEase, prefersReducedMotion } from "@/lib/motion";

/**
 * Scroll storytelling for the landing page only. Elements opt in with data attributes,
 * so the page stays a server component and works fully without JavaScript:
 *
 *   data-parallax="0.12"   drifts the element vertically as it passes (fraction of its height)
 *   data-reveal="image"    unveils an image with a clip-path wipe when it enters
 *   data-reveal="up"       fades and lifts a block when it enters
 *   data-progress-line     a line that fills as its section scrolls through
 *
 * GSAP and Lenis are loaded on demand after first paint, so they never delay the hero.
 * Nothing runs when the visitor prefers reduced motion; content is simply shown.
 */
export function LandingMotion() {
  React.useEffect(() => {
    if (prefersReducedMotion()) return;
    let cleanup = () => {};
    let cancelled = false;

    (async () => {
      const [{ gsap }, { ScrollTrigger }, { default: Lenis }] = await Promise.all([import("gsap"), import("gsap/ScrollTrigger"), import("lenis")]);
      if (cancelled) return;
      gsap.registerPlugin(ScrollTrigger);

      // Smooth wheel scrolling keeps the parallax scrub steady. Touch scrolling stays native.
      const lenis = new Lenis({ lerp: 0.12, smoothWheel: true });
      lenis.on("scroll", ScrollTrigger.update);
      const tick = (time: number) => lenis.raf(time * 1000);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);

      const ctx = gsap.context(() => {
        gsap.utils.toArray<HTMLElement>("[data-parallax]").forEach((el) => {
          const amount = Number(el.dataset.parallax) || 0.1;
          gsap.fromTo(el, { yPercent: -amount * 50 }, { yPercent: amount * 50, ease: "none", scrollTrigger: { trigger: el.parentElement ?? el, start: "top bottom", end: "bottom top", scrub: true } });
        });

        gsap.utils.toArray<HTMLElement>('[data-reveal="image"]').forEach((el) => {
          gsap.fromTo(
            el,
            { clipPath: "inset(18% 12% 18% 12% round 28px)", scale: 1.04 },
            { clipPath: "inset(0% 0% 0% 0% round 28px)", scale: 1, duration: 1.3, ease: gsapEase.out, scrollTrigger: { trigger: el, start: "top 85%", once: true } },
          );
        });

        gsap.utils.toArray<HTMLElement>('[data-reveal="up"]').forEach((el) => {
          gsap.from(el, { autoAlpha: 0, y: 28, duration: 0.9, ease: gsapEase.out, scrollTrigger: { trigger: el, start: "top 88%", once: true } });
        });

        gsap.utils.toArray<HTMLElement>("[data-reveal-stagger]").forEach((group) => {
          gsap.from(group.children, { autoAlpha: 0, y: 24, duration: 0.8, stagger: 0.08, ease: gsapEase.out, scrollTrigger: { trigger: group, start: "top 85%", once: true } });
        });

        gsap.utils.toArray<HTMLElement>("[data-progress-line]").forEach((el) => {
          // Horizontal on wide screens, vertical on narrow ones (matches the layout's CSS).
          const axis = window.matchMedia("(min-width: 1024px)").matches ? "scaleX" : "scaleY";
          gsap.fromTo(el, { [axis]: 0 }, { [axis]: 1, ease: "none", scrollTrigger: { trigger: el.closest("section") ?? el, start: "top 65%", end: "bottom 70%", scrub: 0.6 } });
        });
      });

      cleanup = () => {
        ctx.revert();
        gsap.ticker.remove(tick);
        lenis.destroy();
      };
    })();

    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);

  return null;
}
