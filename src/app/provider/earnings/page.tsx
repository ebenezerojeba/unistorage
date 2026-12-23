import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Landmark, Wallet } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { StatCard } from "@/components/shared/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { PAYMENT_PURPOSE_LABELS } from "@/components/booking/booking-labels";
import { formatNaira } from "@/lib/money";
import { formatDate, formatPercentBps } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { listProviderSettlements, providerEarningsSummary } from "@/modules/settlement/service";
import { getProviderProfileForUser } from "@/modules/provider/service";

export const metadata: Metadata = { title: "Earnings" };

export default async function ProviderEarningsPage() {
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const [{ unsettled, processing, paidOut, recent }, settlements] = await Promise.all([providerEarningsSummary(profile._id.toString()), listProviderSettlements(profile._id.toString())]);
  return (
    <>
      <PageHeader title="Earnings" description="What you earn from paid storage, after STORESPACE's commission. Transport fees aren't included." />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Not yet in a payout" value={formatNaira(unsettled.net)} icon={Wallet} hint={`${unsettled.count} payments`} />
        <StatCard label="Payout being prepared" value={formatNaira(processing.net)} icon={Landmark} hint={`${processing.count} payments`} />
        <StatCard label="Paid out" value={formatNaira(paidOut.payout)} icon={Landmark} hint={`${paidOut.count} payout(s)`} />
      </div>
      {unsettled.refunded + processing.refunded > 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          {formatNaira(unsettled.refunded + processing.refunded)} of storage charges has been refunded to customers on these payments; the figures above already take it off.
        </p>
      )}
      <p className="mt-3 text-sm text-muted-foreground">
        Payouts go to your bank account on file. Payments can go into a payout a few days after they&apos;re received, so refunds can be handled first. If a storage refund is made after a payout, your share is taken off the next one.
      </p>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Payouts</CardTitle>
        </CardHeader>
        <CardContent>
          {settlements.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payouts yet.</p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Payout</TH>
                  <TH>Period</TH>
                  <TH className="text-right">Storage</TH>
                  <TH className="text-right">Refunds</TH>
                  <TH className="text-right">Commission</TH>
                  <TH className="text-right">Paid to you</TH>
                  <TH>Status</TH>
                </tr>
              </THead>
              <TBody>
                {settlements.map((s) => (
                  <TR key={s._id.toString()}>
                    <TD>
                      <span className="font-mono text-xs">{s.reference}</span>
                      {s.payoutReference && <span className="block text-xs text-muted-foreground">Transfer ref {s.payoutReference}</span>}
                    </TD>
                    <TD className="text-sm">
                      {formatDate(s.periodStart)} – {formatDate(s.periodEnd)}
                    </TD>
                    <TD className="text-right tabular-nums">{formatNaira(s.grossKobo)}</TD>
                    <TD className="text-right tabular-nums">{formatNaira(s.refundsKobo + (s.clawbackKobo ?? 0))}</TD>
                    <TD className="text-right tabular-nums">{formatNaira(s.commissionKobo)}</TD>
                    <TD className="text-right font-medium tabular-nums">{formatNaira(s.payoutKobo)}</TD>
                    <TD>
                      <StatusBadge status={s.status === "pending" || s.status === "approved" ? "processing" : s.status} />
                      {s.paidAt && <span className="block text-xs text-muted-foreground">{formatDate(s.paidAt)}</span>}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Recent payments</CardTitle>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <EmptyState icon={Wallet} title="No payments yet" description="Earnings appear when customers pay for bookings." />
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Date</TH>
                  <TH>Booking</TH>
                  <TH className="text-right">Storage</TH>
                  <TH className="text-right">Commission</TH>
                  <TH className="text-right">You earn</TH>
                  <TH>Status</TH>
                </tr>
              </THead>
              <TBody>
                {recent.map((p) => (
                  <TR key={p._id.toString()}>
                    <TD className="text-sm">{formatDate(p.paidAt)}</TD>
                    <TD className="text-sm">
                      {(p.booking as unknown as { reference: string } | null)?.reference}
                      <span className="block text-xs text-muted-foreground">
                        {PAYMENT_PURPOSE_LABELS[p.purpose]}
                        {p.cycleNumber ? ` (month ${p.cycleNumber})` : ""}
                      </span>
                    </TD>
                    <TD className="text-right tabular-nums">{formatNaira(p.storageAmountKobo)}</TD>
                    <TD className="text-right tabular-nums">
                      {formatNaira(p.commissionKobo)} <span className="text-xs text-muted-foreground">({formatPercentBps(p.commissionBps)})</span>
                    </TD>
                    <TD className="text-right font-medium tabular-nums">
                      {formatNaira(p.net)}
                      {p.net !== p.providerEarningKobo && <span className="block text-xs font-normal text-muted-foreground">after refunds</span>}
                    </TD>
                    <TD>
                      <StatusBadge status={settlementState(p.settlement as unknown as { status: string } | null) ?? p.status} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function settlementState(s: { status: string } | null) {
  if (!s) return undefined;
  if (s.status === "paid") return "paid";
  if (s.status === "pending" || s.status === "approved") return "processing";
  return undefined;
}
