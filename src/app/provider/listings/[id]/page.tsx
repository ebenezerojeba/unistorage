import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isValidObjectId } from "mongoose";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { ListingForm } from "@/components/provider/listing-form";
import { PhotoManager } from "@/components/provider/photo-manager";
import { PricingPlans, type PlanView } from "@/components/provider/pricing-plans";
import { ActionButton } from "@/components/shared/action-button";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { getOwnListing, listLocations } from "@/modules/storage/service";
import { toPlain } from "@/lib/utils";
import { aiStatus } from "@/modules/ai/usage";

export const metadata: Metadata = { title: "Edit listing" };

export default async function ListingDetailPage({ params }: PageProps<"/provider/listings/[id]">) {
  const { id } = await params;
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  if (!isValidObjectId(id)) notFound();
  const data = await getOwnListing(profile._id, id).catch(() => null);
  if (!data) notFound();
  const { listing, plans } = data;
  const locations = (await listLocations(profile._id)).map((l) => ({ id: l._id.toString(), name: l.name, area: l.area }));
  const locked = listing.status === "suspended" || listing.status === "archived";
  const canSubmit = (listing.status === "draft" || listing.status === "rejected") && profile.status === "approved";
  const locationId = (listing.location as unknown as { _id: { toString(): string } })._id.toString();

  return (
    <>
      <PageHeader
        title={listing.title}
        description={`Listing status determines whether customers can see and book it.`}
        actions={
          <>
            <StatusBadge status={listing.status} />
            {listing.status === "approved" && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/listings/${listing.slug}`} target="_blank">
                  View public page <ExternalLink aria-hidden />
                </Link>
              </Button>
            )}
          </>
        }
      />
      {listing.reviewNote && (listing.status === "rejected" || listing.status === "suspended") && (
        <Alert tone="error" title="Reviewer note" className="mb-4">
          {listing.reviewNote}
        </Alert>
      )}
      {listing.status === "pending_review" && (
        <Alert tone="warning" className="mb-4">
          Awaiting administrator review. You’ll be notified once a decision is made.
        </Alert>
      )}

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Photos</CardTitle>
            <CardDescription>Show the storage area, entrance and security features.</CardDescription>
          </CardHeader>
          <CardContent>
            <PhotoManager listingId={id} photos={toPlain(listing.photos)} disabled={locked} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{listing.pricingModel === "item" ? "Item pricing" : "Space pricing"}</CardTitle>
            <CardDescription>Capacity and prices per unit. All bookings keep the price agreed at booking time.</CardDescription>
          </CardHeader>
          <CardContent>
            <PricingPlans listingId={id} kind={listing.pricingModel} plans={toPlain(plans) as unknown as PlanView[]} disabled={locked} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            {locked ? (
              <p className="text-sm text-muted-foreground">This listing is {listing.status} and can’t be edited.</p>
            ) : (
              <ListingForm
                listingId={id}
                locations={locations}
                isPublished={listing.status === "approved"}
                hasPlans={plans.length > 0}
                aiAvailable={(await aiStatus()).available}
                initial={{
                  location: locationId,
                  title: listing.title,
                  description: listing.description,
                  categories: listing.categories,
                  pricingModel: listing.pricingModel,
                  spaceType: listing.spaceType ?? undefined,
                  totalAreaSqm: listing.totalAreaSqm ?? undefined,
                  features: listing.features,
                  rules: listing.rules ?? "",
                  pickupAvailable: listing.pickupAvailable,
                }}
              />
            )}
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-2">
          {canSubmit && (
            <ActionButton endpoint={`/api/provider/listings/${id}/submit`} successMessage="Submitted for review">
              Submit for review
            </ActionButton>
          )}
          {!canSubmit && (listing.status === "draft" || listing.status === "rejected") && <Alert tone="info">Your provider account must be verified before you can submit this listing.</Alert>}
          {!locked && (
            <ActionButton
              endpoint={`/api/provider/listings/${id}/archive`}
              variant="outline"
              confirm={{ title: "Archive this listing?", description: "It will be hidden from customers. Existing bookings are not affected.", confirmLabel: "Archive" }}
              successMessage="Listing archived"
              redirectTo="/provider/listings"
            >
              Archive listing
            </ActionButton>
          )}
        </div>
      </div>
    </>
  );
}
