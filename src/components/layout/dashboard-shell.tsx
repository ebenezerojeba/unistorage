import * as React from "react";
import type { SessionUser } from "@/modules/auth/session";
import { Logo } from "./logo";
import { DashboardNav, MobileDashboardNav, type NavItem } from "./dashboard-nav";
import { LogoutButton } from "./logout-button";

const ROLE_LABEL = { customer: "Customer", provider: "Storage provider", admin: "Administrator" } as const;

function UserCard({ user }: { user: SessionUser }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary font-display text-sm font-bold text-primary-foreground" aria-hidden>
        {user.name
          .split(/\s+/)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase())
          .join("")}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{user.name}</p>
        <p className="truncate text-xs text-muted-foreground">{ROLE_LABEL[user.role as keyof typeof ROLE_LABEL] ?? user.email}</p>
      </div>
    </div>
  );
}

export function DashboardShell({ user, nav, children, home }: { user: SessionUser; nav: NavItem[]; children: React.ReactNode; home: string }) {
  const footer = (
    <div className="space-y-2">
      <UserCard user={user} />
      <LogoutButton className="-ml-1 w-full justify-start" />
    </div>
  );
  return (
    <div className="flex min-h-screen flex-col bg-background md:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden border-r border-border/70 bg-[#f6f3ec] md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col">
        <div className="flex h-[4.5rem] items-center px-6">
          <Logo href={home} />
        </div>
        <DashboardNav items={nav} />
        <div className="border-t border-border/70 p-4">{footer}</div>
      </aside>

      {/* Phone top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border/70 bg-background/90 px-4 backdrop-blur-xl md:hidden">
        <Logo href={home} />
        <span className="grid size-9 place-items-center rounded-full bg-primary font-display text-xs font-bold text-primary-foreground" aria-hidden>
          {user.name.slice(0, 1).toUpperCase()}
        </span>
      </header>

      <main id="main" className="min-w-0 flex-1 px-4 pb-28 pt-6 sm:px-6 md:px-8 md:pb-12 md:pt-8 lg:px-10">
        <div className="mx-auto max-w-6xl animate-fade-up">{children}</div>
      </main>

      <MobileDashboardNav items={nav} footer={footer} />
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[clamp(1.6rem,2.6vw,2.1rem)] font-bold leading-tight">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
