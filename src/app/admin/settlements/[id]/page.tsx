import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { ActionButton } from "@/components/shared/action-button";
import { MarkPaidDialog } from "@/components/admin/settlement-dialogs";
import { SettlementBreakdown } from "@/components/admin/settlement-lines";
import { formatNaira } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getSettlementForAdmin } from "@/modules/settlement/service";

export const metadata: Metadata = { title: "Settlement" };

type Named = { name: string } | null;

export default async function AdminSettlementPage({ params }: PageProps<"/admin/settlements/[id]">) {
  const { id } = await params;
  const admin = await requirePageUser(["admin"]);
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const data = await getSettlementForAdmin(admin, id);
  if (!data) notFound();
  const { settlement: s, provider, bank, lines, adjustments } = data;
  const who = (v: unknown) => (v as Named)?.name ?? "—";
  return (
    <>
      <PageHeader title={`Settlement ${s.reference}`} description={provider ? `${provider.displayName} · ${formatDate(s.periodStart)} – ${formatDate(s.periodEnd)}` : undefined} actions={<StatusBadge status={s.status} />} />
      {s.status === "rejected" && (
        <Alert tone="info" className="mb-6" title={`Rejected by ${who(s.rejectedBy)} on ${formatDate(s.rejectedAt, true)}`}>
          {s.rejectionReason} Its payments went back to the pool and can be settled again.
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader>
            <CardTitle>Breakdown</CardTitle>
          </CardHeader>
          <CardContent>
            <SettlementBreakdown
              lines={lines.map((l) => ({ reference: l.reference, bookingReference: (l.booking as unknown as { reference: string } | null)?.reference, paidAt: l.paidAt, commissionBps: l.commissionBps, grossKobo: l.grossKobo, refundKobo: l.refundKobo, commissionKobo: l.commissionKobo, netKobo: l.netKobo }))}
              adjustments={adjustments}
              totals={{ grossKobo: s.grossKobo, refundsKobo: s.refundsKobo, commissionKobo: s.commissionKobo, clawbackKobo: s.clawbackKobo ?? 0, payoutKobo: s.payoutKobo }}
            />
          </CardContent>
        </Card>
        <aside className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Pay to</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {bank ? (
                <>
                  <p className="font-medium">{bank.accountName}</p>
                  <p>{bank.bankName}</p>
                  <p className="font-mono">{bank.accountNumber}</p>
                  {s.status !== "approved" && <p className="text-xs text-muted-foreground">The full account number shows once the settlement is approved.</p>}
                </>
              ) : (
                <p className="text-muted-foreground">No bank details on file.</p>
              )}
              <p className="pt-2 text-lg font-semibold tabular-nums">{formatNaira(s.payoutKobo)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Workflow</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p>Drafted by {who(s.createdBy)} · {formatDate(s.createdAt, true)}</p>
              {s.approvedAt && <p>Approved by {who(s.approvedBy)} · {formatDate(s.approvedAt, true)}</p>}
              {s.paidAt && (
                <p>
                  Paid by {who(s.paidBy)} · {formatDate(s.paidAt, true)} · ref <span className="font-mono">{s.payoutReference}</span>
                </p>
              )}
              {s.notes && <p className="pt-2 text-muted-foreground">Notes: {s.notes}</p>}
              <div className="flex flex-wrap gap-2 pt-3">
                {s.status === "pending" && (
                  <ActionButton endpoint={`/api/admin/settlements/${id}/approve`} size="sm" confirm={{ title: "Approve this settlement?", description: `${formatNaira(s.payoutKobo)} to ${provider?.displayName}. Check the breakdown first.`, confirmLabel: "Approve" }} successMessage="Settlement approved">
                    Approve
                  </ActionButton>
                )}
                {s.status === "approved" && <MarkPaidDialog settlementId={id} amount={formatNaira(s.payoutKobo)} />}
                {(s.status === "pending" || s.status === "approved") && (
                  <ActionButton endpoint={`/api/admin/settlements/${id}/reject`} size="sm" variant="outline" reason={{ label: "Why is it being rejected?", required: true }} confirm={{ title: "Reject this settlement", description: "Its payments go back to the pool." }} successMessage="Settlement rejected">
                    Reject
                  </ActionButton>
                )}
              </div>
            </CardContent>
          </Card>
          <Link href={`/admin/audit-logs?entityId=${id}`} className="block text-sm text-primary hover:underline">
            Audit history
          </Link>
        </aside>
      </div>
    </>
  );
}
