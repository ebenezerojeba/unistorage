import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { StatusBadge } from "@/components/ui/badge";
import { DisputeView } from "@/components/dispute/dispute-view";
import { requirePageUser } from "@/modules/auth/session";
import { getDispute } from "@/modules/dispute/service";

export const metadata: Metadata = { title: "Problem report" };

export default async function CustomerDisputePage({ params }: PageProps<"/customer/disputes/[id]">) {
  const { id } = await params;
  const user = await requirePageUser(["customer"], `/customer/disputes/${id}`);
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const d = await getDispute({ user }, id);
  if (!d) notFound();
  return (
    <>
      <PageHeader
        title={`Report ${d.reference}`}
        description={d.booking ? `About booking ${d.booking.reference}${d.provider ? ` with ${d.provider.displayName}` : ""}` : undefined}
        actions={<StatusBadge status={d.status} />}
      />
      <DisputeView d={d} canReply />
      {d.booking && (
        <Link href={`/customer/bookings/${d.booking.id}`} className="mt-4 block text-sm text-primary hover:underline">
          View the booking
        </Link>
      )}
    </>
  );
}
