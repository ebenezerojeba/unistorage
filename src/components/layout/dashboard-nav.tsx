"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell, Boxes, CalendarCheck, ClipboardList, CreditCard, FileClock, Gavel, Home, KeyRound, Landmark, LayoutDashboard,
  ListChecks, MapPin, Package, Repeat, Settings, ShieldCheck, Truck, User, Users, Wallet, Warehouse, Sparkles,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = {
  Bell, Boxes, CalendarCheck, ClipboardList, CreditCard, FileClock, Gavel, Home, KeyRound, Landmark, LayoutDashboard,
  ListChecks, MapPin, Package, Repeat, Settings, ShieldCheck, Truck, User, Users, Wallet, Warehouse, Sparkles,
} satisfies Record<string, LucideIcon>;

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS };

export function DashboardNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const root = items[0]?.href;
  return (
    <nav aria-label="Dashboard" className="overflow-x-auto px-2 pb-2 md:pb-0">
      <ul className="flex gap-1 md:flex-col">
        {items.map((item) => {
          const Icon = ICONS[item.icon];
          const active = item.href === root ? pathname === root : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-sm",
                  active ? "bg-secondary font-medium text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
