import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { Plus, Warehouse } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Alert } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/badge";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { listOwnListings } from "@/modules/storage/service";
import { formatNaira } from "@/lib/money";

export const metadata: Metadata = { title: "Listings" };

export default async function ListingsPage() {
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const listings = await listOwnListings(profile._id);
  return (
    <>
      <PageHeader
        title="Storage listings"
        description="What customers see and book."
        actions={
          <Button asChild>
            <Link href="/provider/listings/new">
              <Plus aria-hidden /> New listing
            </Link>
          </Button>
        }
      />
      {profile.status !== "approved" && (
        <Alert tone="info" className="mb-4">
          You can prepare drafts now. Listings can be submitted for review once your <Link href="/provider/onboarding" className="underline">verification</Link> is approved.
        </Alert>
      )}
      {listings.length === 0 ? (
        <EmptyState icon={Warehouse} title="No listings yet" description="Create a listing, add photos and pricing, then submit it for review." />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {listings.map((l) => {
            const loc = l.location as unknown as { name: string; area: string } | null;
            const from = l.minDailyKobo ?? l.minWeeklyKobo ?? l.minMonthlyKobo;
            const per = l.minDailyKobo != null ? "/day" : l.minWeeklyKobo != null ? "/week" : "/month";
            return (
              <li key={l._id.toString()}>
                <Link href={`/provider/listings/${l._id}`}>
                  <Card className="h-full overflow-hidden transition-colors hover:border-primary">
                    <div className="relative aspect-[16/9] bg-muted">
                      {l.photos[0] ? <Image src={l.photos[0].url} alt="" fill sizes="400px" className="object-cover" /> : <div className="grid h-full place-items-center text-xs text-muted-foreground">No photo</div>}
                    </div>
                    <div className="space-y-1 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="line-clamp-2 font-semibold">{l.title}</h2>
                        <StatusBadge status={l.status} />
                      </div>
                      <p className="text-sm text-muted-foreground">{loc ? `${loc.name} · ${loc.area}` : "—"}</p>
                      <p className="text-sm">{from != null ? `From ${formatNaira(from)}${per}` : "No pricing yet"} · {l.totalUnits} units</p>
                    </div>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
