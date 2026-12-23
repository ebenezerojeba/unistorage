import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { StatusBadge } from "@/components/ui/badge";
import { DisputeView } from "@/components/dispute/dispute-view";
import { requirePageUser } from "@/modules/auth/session";
import { getDispute } from "@/modules/dispute/service";
import { getProviderProfileForUser } from "@/modules/provider/service";

export const metadata: Metadata = { title: "Problem report" };

export default async function ProviderDisputePage({ params }: PageProps<"/provider/disputes/[id]">) {
  const { id } = await params;
  const user = await requirePageUser(["provider"], `/provider/disputes/${id}`);
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const d = await getDispute({ user, providerId: profile._id.toString() }, id);
  if (!d) notFound();
  return (
    <>
      <PageHeader title={`Report ${d.reference}`} description={d.booking ? `About booking ${d.booking.reference}` : undefined} actions={<StatusBadge status={d.status} />} />
      <DisputeView d={d} canReply />
      {d.booking && (
        <Link href={`/provider/bookings/${d.booking.id}`} className="mt-4 block text-sm text-primary hover:underline">
          View the booking
        </Link>
      )}
    </>
  );
}
