import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PROVIDER_NAV } from "@/components/layout/nav-config";
import { requirePageUser } from "@/modules/auth/session";

export default async function ProviderLayout({ children }: LayoutProps<"/provider">) {
  const user = await requirePageUser(["provider"], "/provider");
  return (
    <DashboardShell user={user} nav={PROVIDER_NAV} home="/provider">
      {children}
    </DashboardShell>
  );
}
