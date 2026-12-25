"use client";

import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { duration, ease, fadeUp, stagger } from "@/lib/motion";

export function MobileNav({ links, signedIn, dashboardHref }: { links: { href: string; label: string }[]; signedIn: boolean; dashboardHref?: string }) {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <Button variant="ghost" size="icon" aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen((o) => !o)}>
        {open ? <X className="size-5!" /> : <Menu className="size-5!" />}
      </Button>
      <AnimatePresence>
        {open && (
          <motion.nav
            id="mobile-menu"
            aria-label="Mobile"
            className="fixed inset-x-0 bottom-0 top-16 z-40 flex flex-col overflow-y-auto bg-background px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 md:top-[4.5rem]"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0, transition: { duration: duration.base, ease: ease.outQuint } }}
            exit={{ opacity: 0, y: -8, transition: { duration: duration.fast } }}
          >
            <motion.ul className="divide-y divide-border/70" initial="hidden" animate="show" variants={stagger(0.04, 0.05)}>
              {links.map((l) => (
                <motion.li key={l.href} variants={fadeUp}>
                  <Link href={l.href} onClick={() => setOpen(false)} className="flex items-center justify-between py-4 font-display text-xl font-semibold tracking-tight">
                    {l.label}
                    <ArrowUpRight className="size-5 text-muted-foreground" aria-hidden />
                  </Link>
                </motion.li>
              ))}
            </motion.ul>
            <div className="mt-auto flex flex-col gap-2 pt-8">
              {signedIn ? (
                <Button asChild size="lg" className="w-full">
                  <Link href={dashboardHref!} onClick={() => setOpen(false)}>
                    My dashboard
                  </Link>
                </Button>
              ) : (
                <>
                  <Button asChild size="lg" className="w-full">
                    <Link href="/register" onClick={() => setOpen(false)}>
                      Get started
                    </Link>
                  </Button>
                  <Button asChild size="lg" variant="outline" className="w-full">
                    <Link href="/login" onClick={() => setOpen(false)}>
                      Sign in
                    </Link>
                  </Button>
                </>
              )}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </div>
  );
}
