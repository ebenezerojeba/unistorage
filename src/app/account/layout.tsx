import { DashboardShell } from "@/components/layout/dashboard-shell";
import { ADMIN_NAV, CUSTOMER_NAV, PROVIDER_NAV } from "@/components/layout/nav-config";
import { dashboardPath, requirePageUser } from "@/modules/auth/session";

export default async function AccountLayout({ children }: LayoutProps<"/account">) {
  const user = await requirePageUser(undefined, "/account");
  const nav = user.role === "admin" ? ADMIN_NAV : user.role === "provider" ? PROVIDER_NAV : CUSTOMER_NAV;
  return (
    <DashboardShell user={user} nav={nav} home={dashboardPath(user.role)}>
      {children}
    </DashboardShell>
  );
}
