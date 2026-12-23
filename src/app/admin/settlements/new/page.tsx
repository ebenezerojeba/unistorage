import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { CreateSettlementForm } from "@/components/admin/settlement-dialogs";
import { SettlementBreakdown } from "@/components/admin/settlement-lines";
import { sp } from "@/lib/search-params";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { Booking } from "@/modules/booking/model";
import { ProviderProfile } from "@/modules/provider/model";
import { settlementCandidates } from "@/modules/settlement/service";

export const metadata: Metadata = { title: "Prepare settlement" };

export default async function NewSettlementPage({ searchParams }: PageProps<"/admin/settlements/new">) {
  await requirePageUser(["admin"]);
  const q = await searchParams;
  const providerId = sp(q.provider);
  if (!providerId || !/^[a-f\d]{24}$/i.test(providerId)) notFound();
  const until = sp(q.until);
  const periodEnd = until && /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : undefined;
  const profile = await ProviderProfile.findById(providerId).select("displayName status +bank").lean();
  if (!profile) notFound();
  const c = await settlementCandidates(providerId, { periodEnd });
  const books = new Map((await Booking.find({ _id: { $in: c.payments.map((p) => p.booking) } }).select("reference").lean()).map((b) => [b._id.toString(), b.reference as string]));
  const held = Object.entries(c.held).filter(([, n]) => n > 0);
  const heldText: Record<string, string> = { holdPeriod: "inside the hold period", refundPending: "with a refund still processing", review: "flagged for payment review", dispute: "on a booking with an open dispute" };
  return (
    <>
      <PageHeader title={`Settle ${profile.displayName}`} description={`Payments received up to ${formatDate(c.cutoff, true)} (payments wait ${c.settlementHoldDays} day(s) before they can be settled).`} />
      <form className="mb-6 flex flex-wrap items-end gap-2">
        <input type="hidden" name="provider" value={providerId} />
        <div className="space-y-1.5">
          <Label htmlFor="until">Include payments up to</Label>
          <Input id="until" type="date" name="until" defaultValue={periodEnd} />
        </div>
        <Button type="submit" variant="outline">
          Update
        </Button>
      </form>
      {!profile.bank && (
        <Alert tone="warning" className="mb-6" title="No bank details">
          This provider hasn&apos;t added a bank account, so a settlement can&apos;t be drafted yet.
        </Alert>
      )}
      {held.length > 0 && (
        <Alert tone="info" className="mb-6" title="Not included yet">
          {held.map(([k, n]) => `${n} payment(s) ${heldText[k]}`).join("; ")}.
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Breakdown</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {c.payments.length === 0 && c.adjustments.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing is ready to settle.</p>
          ) : (
            <>
              <SettlementBreakdown
                lines={c.payments.map((p) => ({ ...p, bookingReference: books.get(p.booking.toString()) }))}
                adjustments={c.adjustments}
                totals={{ grossKobo: c.totals.grossKobo, refundsKobo: c.totals.refundsKobo, commissionKobo: c.totals.commissionKobo, clawbackKobo: c.totals.clawbackKobo, payoutKobo: c.totals.payoutKobo }}
              />
              {profile.bank && c.totals.payoutKobo > 0 && <CreateSettlementForm providerId={providerId} periodEnd={periodEnd} />}
            </>
          )}
        </CardContent>
      </Card>
      <p className="mt-4 text-sm">
        <Link href="/admin/settlements" className="text-primary hover:underline">
          ← All settlements
        </Link>
      </p>
    </>
  );
}
