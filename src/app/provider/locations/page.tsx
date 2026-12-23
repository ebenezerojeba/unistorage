import type { Metadata } from "next";
import Link from "next/link";
import { MapPin, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { listLocations } from "@/modules/storage/service";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Locations" };

export default async function LocationsPage() {
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const locations = await listLocations(profile._id);
  return (
    <>
      <PageHeader
        title="Storage locations"
        description="The physical places where you keep customers' belongings."
        actions={
          <Button asChild>
            <Link href="/provider/locations/new">
              <Plus aria-hidden /> Add location
            </Link>
          </Button>
        }
      />
      {locations.length === 0 ? (
        <EmptyState icon={MapPin} title="No locations yet" description="Add your first storage location with its address and opening hours." action={<Button asChild><Link href="/provider/locations/new">Add location</Link></Button>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {locations.map((l) => (
            <Link key={l._id.toString()} href={`/provider/locations/${l._id}`}>
              <Card className="h-full p-4 transition-colors hover:border-primary">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold">{l.name}</h2>
                  <Badge tone={l.isActive ? "success" : "neutral"}>{l.isActive ? "Active" : "Inactive"}</Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {l.addressLine}, {l.area}, {l.city}
                </p>
                {l.securityFeatures.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{l.securityFeatures.join(" · ")}</p>}
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
