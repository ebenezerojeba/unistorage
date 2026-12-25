"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/** Sticky header that gains a surface and hairline once the page scrolls, so it never fights the hero. */
export function HeaderFrame({ children }: { children: React.ReactNode }) {
  const [scrolled, setScrolled] = React.useState(false);
  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header
      data-scrolled={scrolled || undefined}
      className={cn(
        "sticky top-0 z-40 border-b border-transparent transition-[background-color,border-color,box-shadow] duration-300",
        scrolled ? "border-border/70 bg-background/85 shadow-[0_8px_24px_-18px_rgb(13_42_31/0.35)] backdrop-blur-xl" : "bg-background/0",
      )}
    >
      {children}
    </header>
  );
}
