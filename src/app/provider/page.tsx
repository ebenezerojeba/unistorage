import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MapPin, ShieldCheck, Warehouse, Boxes } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { StatCard } from "@/components/shared/stat-card";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { StorageListing, StorageLocation } from "@/modules/storage/model";
import { CollectionRequest } from "@/modules/collection/model";
import { listNotifications } from "@/modules/notification/service";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Provider dashboard" };

export default async function ProviderHome() {
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const [live, pending, drafts, locations, capacity, notes, toApprove] = await Promise.all([
    StorageListing.countDocuments({ provider: profile._id, status: "approved" }),
    StorageListing.countDocuments({ provider: profile._id, status: "pending_review" }),
    StorageListing.countDocuments({ provider: profile._id, status: { $in: ["draft", "rejected"] } }),
    StorageLocation.countDocuments({ provider: profile._id, isActive: true }),
    StorageListing.aggregate<{ units: number }>([{ $match: { provider: profile._id, status: "approved" } }, { $group: { _id: null, units: { $sum: "$totalUnits" } } }]),
    listNotifications(user.id, 5),
    CollectionRequest.countDocuments({ provider: profile._id, status: "requested" }),
  ]);

  return (
    <>
      <PageHeader title={`Welcome, ${profile.displayName}`} description="Manage your storage business on STORESPACE." actions={<StatusBadge status={profile.status} />} />
      {profile.status !== "approved" && (
        <Alert tone={profile.status === "suspended" || profile.status === "rejected" ? "error" : "info"} className="mb-6">
          {profile.status === "pending" ? "Your verification is under review." : "Complete verification to start accepting bookings."}{" "}
          <Link href="/provider/onboarding" className="font-medium underline">
            Go to verification
          </Link>
        </Alert>
      )}
      {toApprove > 0 && (
        <Alert tone="warning" className="mb-6">
          {toApprove} collection request{toApprove === 1 ? " is" : "s are"} waiting for you.{" "}
          <Link href="/provider/collections?status=requested" className="font-medium underline">
            Review collections
          </Link>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Live listings" value={live} icon={Warehouse} hint={pending ? `${pending} awaiting review` : undefined} />
        <StatCard label="Drafts" value={drafts} icon={Warehouse} />
        <StatCard label="Active locations" value={locations} icon={MapPin} />
        <StatCard label="Listed capacity (units)" value={capacity[0]?.units ?? 0} icon={Boxes} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Next steps</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {locations === 0 && (
              <Button asChild>
                <Link href="/provider/locations/new">Add a location</Link>
              </Button>
            )}
            <Button asChild variant={locations === 0 ? "outline" : "default"}>
              <Link href="/provider/listings/new">Create a listing</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/provider/onboarding">
                <ShieldCheck aria-hidden /> Verification
              </Link>
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent notifications</CardTitle>
          </CardHeader>
          <CardContent>
            {notes.length === 0 ? (
              <p className="text-sm text-muted-foreground">You’re all caught up.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {notes.map((n) => (
                  <li key={n._id.toString()}>
                    <p className="font-medium">{n.title}</p>
                    <p className="text-muted-foreground">{n.body}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(n.createdAt, true)}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
