import * as React from "react";
import type { SessionUser } from "@/modules/auth/session";
import { Logo } from "./logo";
import { DashboardNav, type NavItem } from "./dashboard-nav";
import { LogoutButton } from "./logout-button";

export function DashboardShell({ user, nav, children, home }: { user: SessionUser; nav: NavItem[]; children: React.ReactNode; home: string }) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b bg-card md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex h-16 items-center justify-between px-4">
          <Logo href={home} />
        </div>
        <DashboardNav items={nav} />
        <div className="hidden border-t p-4 md:block">
          <p className="truncate text-sm font-medium">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
          <LogoutButton className="mt-2 -ml-2" />
        </div>
      </aside>
      <main id="main" className="min-w-0 flex-1 px-4 py-6 md:px-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
