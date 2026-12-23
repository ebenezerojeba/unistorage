import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent } from "@/components/ui/card";
import { ListingForm } from "@/components/provider/listing-form";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { listLocations } from "@/modules/storage/service";

export const metadata: Metadata = { title: "New listing" };

export default async function NewListingPage() {
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const locations = (await listLocations(profile._id)).filter((l) => l.isActive).map((l) => ({ id: l._id.toString(), name: l.name, area: l.area }));
  return (
    <>
      <PageHeader title="New listing" description="Start with the basics. You'll add photos and pricing next." />
      <Card>
        <CardContent className="pt-5">
          <ListingForm locations={locations} />
        </CardContent>
      </Card>
    </>
  );
}
