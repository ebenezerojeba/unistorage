import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isValidObjectId } from "mongoose";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { ActionButton } from "@/components/shared/action-button";
import { requirePageUser } from "@/modules/auth/session";
import { getListingForAdmin } from "@/modules/storage/service";
import { CATEGORY_LABELS, type StorageCategory } from "@/modules/storage/constants";
import { formatNaira } from "@/lib/money";
import { humanize } from "@/lib/utils";

export const metadata: Metadata = { title: "Listing review" };

export default async function AdminListingDetail({ params }: PageProps<"/admin/listings/[id]">) {
  await requirePageUser(["admin"]);
  const { id } = await params;
  if (!isValidObjectId(id)) notFound();
  const data = await getListingForAdmin(id).catch(() => null);
  if (!data) notFound();
  const { listing: l, plans } = data;
  const prov = l.provider as unknown as { _id: string; displayName: string; status: string; providerType: string };
  const loc = l.location as unknown as { name: string; addressLine: string; area: string; city: string; securityFeatures: string[]; openingHours: unknown[] };
  const endpoint = `/api/admin/listings/${id}/decision`;

  return (
    <>
      <PageHeader
        title={l.title}
        description={`${humanize(l.pricingModel)}-based${l.spaceType ? ` · ${l.spaceType}` : ""} · ${loc.area}, ${loc.city}`}
        actions={<StatusBadge status={l.status} />}
      />
      {prov.status !== "approved" && (
        <Alert tone="warning" className="mb-4">
          Provider <Link href={`/admin/providers/${prov._id}`} className="underline">{prov.displayName}</Link> is {prov.status}. The listing can’t be published until they’re verified.
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Card>
            <CardContent className="pt-5">
              {l.photos.length ? (
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(l.photos as { url: string; publicId: string }[]).map((p, i) => (
                    <li key={p.publicId} className="relative aspect-[4/3] overflow-hidden rounded-md bg-muted">
                      <Image src={p.url} alt={`Photo ${i + 1}`} fill sizes="300px" className="object-cover" />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No photos.</p>
              )}
              <p className="mt-4 whitespace-pre-line text-sm">{l.description}</p>
              {l.rules && <p className="mt-3 whitespace-pre-line text-sm text-muted-foreground">Rules: {l.rules}</p>}
              <p className="mt-3 text-sm">Categories: {(l.categories as string[]).map((c) => CATEGORY_LABELS[c as StorageCategory]).join(", ")}</p>
              <p className="text-sm">Pickup: {l.pickupAvailable ? "Accepted" : "No"}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Pricing units</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y text-sm">
                {plans.map((p) => (
                  <li key={p._id.toString()} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      {p.name} · {p.totalUnits} units {!p.isActive && "(inactive)"}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {[p.dailyPriceKobo != null && `${formatNaira(p.dailyPriceKobo)}/day`, p.weeklyPriceKobo != null && `${formatNaira(p.weeklyPriceKobo)}/wk`, p.monthlyPriceKobo != null && `${formatNaira(p.monthlyPriceKobo)}/mo`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Location</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-medium">{loc.name}</p>
            <p>{loc.addressLine}</p>
            <p className="text-muted-foreground">Security: {loc.securityFeatures.join(", ") || "None listed"}</p>
            <p className="text-muted-foreground">Opening days set: {loc.openingHours.length}</p>
            <p className="pt-2">
              Provider:{" "}
              <Link href={`/admin/providers/${prov._id}`} className="text-primary underline">
                {prov.displayName}
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        {l.status === "pending_review" && (
          <>
            <ActionButton endpoint={endpoint} body={{ decision: "approve" }} disabled={prov.status !== "approved"} confirm={{ title: "Approve and publish this listing?", confirmLabel: "Approve" }} successMessage="Listing approved">
              Approve &amp; publish
            </ActionButton>
            <ActionButton endpoint={endpoint} body={{ decision: "reject" }} variant="outline" confirm={{ title: "Reject listing", confirmLabel: "Reject" }} reason={{ label: "What needs to change? (shared with the provider)", required: true }} successMessage="Listing rejected">
              Reject
            </ActionButton>
          </>
        )}
        {(l.status === "approved" || l.status === "pending_review") && (
          <ActionButton endpoint={endpoint} body={{ decision: "suspend" }} variant="destructive" confirm={{ title: "Suspend listing", description: "It will be hidden from search immediately. Existing bookings continue.", confirmLabel: "Suspend" }} reason={{ label: "Reason (shared with the provider)", required: true }} successMessage="Listing suspended">
            Suspend
          </ActionButton>
        )}
        {l.status === "suspended" && (
          <ActionButton endpoint={endpoint} body={{ decision: "reinstate" }} disabled={prov.status !== "approved"} confirm={{ title: "Reinstate listing?", confirmLabel: "Reinstate" }} successMessage="Listing reinstated">
            Reinstate
          </ActionButton>
        )}
      </div>
    </>
  );
}
