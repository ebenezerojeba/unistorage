import { DashboardShell } from "@/components/layout/dashboard-shell";
import { ADMIN_NAV } from "@/components/layout/nav-config";
import { requirePageUser } from "@/modules/auth/session";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const user = await requirePageUser(["admin"], "/admin");
  return (
    <DashboardShell user={user} nav={ADMIN_NAV} home="/admin">
      {children}
    </DashboardShell>
  );
}
