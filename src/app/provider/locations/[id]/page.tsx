import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isValidObjectId } from "mongoose";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent } from "@/components/ui/card";
import { LocationForm } from "@/components/provider/location-form";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { StorageLocation } from "@/modules/storage/model";

export const metadata: Metadata = { title: "Edit location" };

export default async function EditLocationPage({ params }: PageProps<"/provider/locations/[id]">) {
  const { id } = await params;
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  if (!isValidObjectId(id)) notFound();
  const loc = await StorageLocation.findOne({ _id: id, provider: profile._id }).lean();
  if (!loc) notFound();
  return (
    <>
      <PageHeader title={loc.name} description={`${loc.area}, ${loc.city}`} />
      <Card>
        <CardContent className="pt-5">
          <LocationForm
            locationId={id}
            initial={{
              name: loc.name,
              addressLine: loc.addressLine,
              latitude: loc.geo?.coordinates?.[1],
              longitude: loc.geo?.coordinates?.[0],
              area: loc.area,
              city: loc.city,
              state: loc.state,
              landmark: loc.landmark ?? "",
              nearbyUniversity: loc.nearbyUniversity ?? "",
              securityFeatures: loc.securityFeatures,
              isActive: loc.isActive,
              openingHours: loc.openingHours.map((h: { day: number; open?: string | null; close?: string | null; closed?: boolean | null }) => ({ day: h.day, open: h.open ?? undefined, close: h.close ?? undefined, closed: !!h.closed })),
            }}
          />
        </CardContent>
      </Card>
    </>
  );
}
