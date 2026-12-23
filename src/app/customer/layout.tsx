import { DashboardShell } from "@/components/layout/dashboard-shell";
import { CUSTOMER_NAV } from "@/components/layout/nav-config";
import { requirePageUser } from "@/modules/auth/session";

export default async function CustomerLayout({ children }: LayoutProps<"/customer">) {
  const user = await requirePageUser(["customer"], "/customer");
  return (
    <DashboardShell user={user} nav={CUSTOMER_NAV} home="/customer">
      {children}
    </DashboardShell>
  );
}
