"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  Bell, Boxes, CalendarCheck, ClipboardList, CreditCard, FileClock, Gavel, Home, KeyRound, Landmark, LayoutDashboard,
  ListChecks, MapPin, Menu, Package, Repeat, Settings, ShieldCheck, Truck, User, Users, Wallet, Warehouse, Sparkles, X,
  type LucideIcon,
} from "lucide-react";
import { duration, ease, spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

const ICONS = {
  Bell, Boxes, CalendarCheck, ClipboardList, CreditCard, FileClock, Gavel, Home, KeyRound, Landmark, LayoutDashboard,
  ListChecks, MapPin, Package, Repeat, Settings, ShieldCheck, Truck, User, Users, Wallet, Warehouse, Sparkles,
} satisfies Record<string, LucideIcon>;

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; group?: string; tab?: boolean; /** Shorter label for the phone tab bar. */ tabLabel?: string };

function useActive(items: NavItem[]) {
  const pathname = usePathname();
  const root = items[0]?.href;
  return (item: NavItem) => (item.href === root ? pathname === root : pathname === item.href || pathname.startsWith(`${item.href}/`));
}

/** Items grouped by section, keeping each group in first-appearance order. */
function grouped(items: NavItem[]) {
  const map = new Map<string, NavItem[]>();
  for (const i of items) {
    const g = i.group ?? "";
    map.set(g, [...(map.get(g) ?? []), i]);
  }
  return [...map.entries()];
}

/** Desktop sidebar: grouped sections with a sliding active indicator. */
export function DashboardNav({ items, layoutGroup = "side" }: { items: NavItem[]; layoutGroup?: string }) {
  const isActive = useActive(items);
  return (
    <nav aria-label="Dashboard" className="flex-1 overflow-y-auto px-3 py-2">
      {grouped(items).map(([group, list]) => (
        <div key={group || "main"} className="mb-4">
          {group && group !== "Overview" && <p className="px-3 pb-1.5 pt-2 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">{group}</p>}
          <ul className="space-y-0.5">
            {list.map((item) => {
              const Icon = ICONS[item.icon];
              const active = isActive(item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors",
                      active ? "font-semibold text-primary" : "text-foreground/70 hover:bg-foreground/[0.04] hover:text-foreground",
                    )}
                  >
                    {active && <motion.span layoutId={`${layoutGroup}-active`} className="absolute inset-0 rounded-xl bg-secondary" transition={spring.gentle} />}
                    <Icon className="relative size-[1.05rem]" aria-hidden />
                    <span className="relative">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * Phones: a bottom tab bar with the four most-used pages, plus "More", which opens the
 * full navigation as a sheet. Thumb-reachable, and the page keeps its full height.
 */
export function MobileDashboardNav({ items, footer }: { items: NavItem[]; footer: React.ReactNode }) {
  const isActive = useActive(items);
  const [open, setOpen] = React.useState(false);
  const tabs = items.filter((i) => i.tab).slice(0, 4);
  const moreActive = !tabs.some(isActive);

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
    <>
      <nav aria-label="Dashboard shortcuts" className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/92 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        <ul className="grid grid-cols-5">
          {tabs.map((item) => {
            const Icon = ICONS[item.icon];
            const active = isActive(item);
            return (
              <li key={item.href}>
                <Link href={item.href} aria-current={active ? "page" : undefined} className={cn("flex flex-col items-center gap-1 py-2.5 text-[0.68rem] font-medium", active ? "text-primary" : "text-muted-foreground")}>
                  <span className={cn("grid h-7 w-12 place-items-center rounded-full transition-colors", active && "bg-secondary")}>
                    <Icon className="size-[1.1rem]" aria-hidden />
                  </span>
                  <span className="max-w-full truncate px-1">{item.tabLabel ?? item.label}</span>
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-expanded={open}
              aria-controls="dash-more"
              className={cn("flex w-full flex-col items-center gap-1 py-2.5 text-[0.68rem] font-medium", moreActive ? "text-primary" : "text-muted-foreground")}
            >
              <span className={cn("grid h-7 w-12 place-items-center rounded-full", moreActive && "bg-secondary")}>
                <Menu className="size-[1.1rem]" aria-hidden />
              </span>
              More
            </button>
          </li>
        </ul>
      </nav>

      <AnimatePresence>
        {open && (
          <>
            <motion.div className="fixed inset-0 z-50 bg-forest/45 backdrop-blur-[2px] md:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)} />
            <motion.div
              id="dash-more"
              role="dialog"
              aria-modal="true"
              aria-label="All pages"
              className="fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-card px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-float md:hidden"
              initial={{ y: "100%" }}
              animate={{ y: 0, transition: { duration: duration.base, ease: ease.outQuint } }}
              exit={{ y: "100%", transition: { duration: duration.fast } }}
            >
              <div className="mb-2 flex items-center justify-between px-3">
                <span aria-hidden className="mx-auto h-1.5 w-10 rounded-full bg-border" />
                <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="absolute right-4 top-3 grid size-9 place-items-center rounded-full hover:bg-muted">
                  <X className="size-4" />
                </button>
              </div>
              {/* Close the sheet as soon as a page is chosen. */}
              <div onClickCapture={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
                <DashboardNav items={items} layoutGroup="sheet" />
              </div>
              <div className="border-t px-3 pt-3">{footer}</div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
