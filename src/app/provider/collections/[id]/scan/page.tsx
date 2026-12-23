import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { InventoryList } from "@/components/inventory/inventory-list";
import { ReleaseForm } from "@/components/collection/release-form";
import { sp } from "@/lib/search-params";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderCollection } from "@/modules/collection/service";
import { getProviderProfileForUser } from "@/modules/provider/service";

export const metadata: Metadata = { title: "Scan collection", referrer: "no-referrer" };

/**
 * Where the customer's QR code points. Opening it changes nothing: the token
 * is only checked and used when the provider confirms the release (POST),
 * so link previews or a second scan can't consume it.
 */
export default async function ScanCollectionPage({ params, searchParams }: PageProps<"/provider/collections/[id]/scan">) {
  const { id } = await params;
  const token = sp((await searchParams).t);
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  // After sign-in, come back here with the token (it's only usable by this request's provider).
  const user = await requirePageUser(["provider"], `/provider/collections/${id}/scan${token ? `?t=${encodeURIComponent(token)}` : ""}`);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const data = await getProviderCollection(profile._id.toString(), id);
  if (!data) notFound();
  const { request: c, items, pastDue } = data;
  return (
    <>
      <PageHeader title={`Collection ${c.reference}`} description={`For ${c.collectorName}`} />
      <div className="max-w-2xl space-y-6">
        {c.status !== "approved" ? (
          <Alert tone="warning" title="Nothing to release">
            {c.status === "completed" ? `These items were already released to ${c.releasedTo} on ${formatDate(c.completedAt, true)}.` : `This collection is ${c.status}.`}
          </Alert>
        ) : pastDue ? (
          <Alert tone="warning" title="Don't release yet">
            The customer&apos;s monthly payment is overdue.
          </Alert>
        ) : !token ? (
          <Alert tone="error">This link has no QR token. Ask the customer for their code instead.</Alert>
        ) : (
          <Card>
            <CardContent className="pt-5">
              <ReleaseForm requestId={c._id.toString()} collectorName={c.collectorName} token={token} />
            </CardContent>
          </Card>
        )}
        <InventoryList items={items} showSlot />
      </div>
    </>
  );
}
