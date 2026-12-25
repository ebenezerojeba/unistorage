import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { ActionButton } from "@/components/shared/action-button";
import { MarkPaidDialog, PayoutOtpDialog, SendPayoutDialog } from "@/components/admin/settlement-dialogs";
import { SettlementBreakdown } from "@/components/admin/settlement-lines";
import { formatNaira } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getSettlementForAdmin } from "@/modules/settlement/service";
import { payoutReadiness } from "@/modules/settlement/payout";

export const metadata: Metadata = { title: "Settlement" };

type Named = { name: string } | null;

export default async function AdminSettlementPage({ params }: PageProps<"/admin/settlements/[id]">) {
  const { id } = await params;
  const admin = await requirePageUser(["admin"]);
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const data = await getSettlementForAdmin(admin, id);
  if (!data) notFound();
  const { settlement: s, provider, bank, lines, adjustments } = data;
  const readiness = await payoutReadiness(admin, id);
  const attempts = (s.transfers ?? []) as { reference: string; status: string; amountKobo: number; accountLast4?: string; message?: string; initiatedAt: Date; initiatedBy: unknown }[];
  const current = attempts.at(-1);
  const account = bank ? `${bank.accountName}, ${bank.bankName} ${bank.accountNumber.slice(-4).padStart(bank.accountNumber.length, "•")}` : "the provider";
  const who = (v: unknown) => (v as Named)?.name ?? "—";
  return (
    <>
      <PageHeader title={`Settlement ${s.reference}`} description={provider ? `${provider.displayName} · ${formatDate(s.periodStart)} – ${formatDate(s.periodEnd)}` : undefined} actions={<StatusBadge status={s.status} />} />
      {s.status === "rejected" && (
        <Alert tone="info" className="mb-6" title={`Rejected by ${who(s.rejectedBy)} on ${formatDate(s.rejectedAt, true)}`}>
          {s.rejectionReason} Its payments went back to the pool and can be settled again.
        </Alert>
      )}
      {s.status === "sending" && current && (
        <Alert tone={current.status === "otp" ? "warning" : "info"} className="mb-6" title={current.status === "otp" ? "Waiting for the OTP" : "Payout on its way"}>
          {current.status === "otp"
            ? "Paystack is holding this transfer until someone enters the OTP it sent to your Paystack business owner."
            : `${current.message ?? "Paystack is processing the transfer."} The status updates when Paystack tells us, or use “Check status”. Don't pay this settlement any other way meanwhile.`}
        </Alert>
      )}
      {s.status === "approved" && current && ["failed", "reversed", "abandoned", "blocked", "rejected", "not_found"].includes(current.status) && (
        <Alert tone="error" className="mb-6" title={current.status === "reversed" ? "The last payout was reversed" : "The last payout didn't go through"}>
          {current.message ?? "Paystack didn't complete the transfer."} No money left your Paystack balance for it{current.status === "reversed" ? " in the end" : ""}. Fix the cause, then send it again, or reject the settlement.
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
              {s.status === "approved" && readiness.enabled && !readiness.canSend && (
                <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <p className="font-medium">Can&apos;t send through Paystack yet</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    {readiness.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-3">
                {s.status === "pending" && (
                  <ActionButton endpoint={`/api/admin/settlements/${id}/approve`} size="sm" confirm={{ title: "Approve this settlement?", description: `${formatNaira(s.payoutKobo)} to ${provider?.displayName}. Check the breakdown first.`, confirmLabel: "Approve" }} successMessage="Settlement approved">
                    Approve
                  </ActionButton>
                )}
                {s.status === "approved" && readiness.canSend && <SendPayoutDialog settlementId={id} amount={formatNaira(s.payoutKobo)} account={account} />}
                {s.status === "sending" && current?.status === "otp" && <PayoutOtpDialog settlementId={id} />}
                {(s.status === "sending" || (s.status === "paid" && current?.status === "success")) && (
                  <ActionButton endpoint={`/api/admin/settlements/${id}/sync`} size="sm" variant="outline" successMessage="Checked with Paystack">
                    Check status
                  </ActionButton>
                )}
                {s.status === "approved" && <MarkPaidDialog settlementId={id} amount={formatNaira(s.payoutKobo)} manual={readiness.enabled} />}
                {(s.status === "pending" || s.status === "approved") && (
                  <ActionButton endpoint={`/api/admin/settlements/${id}/reject`} size="sm" variant="outline" reason={{ label: "Why is it being rejected?", required: true }} confirm={{ title: "Reject this settlement", description: "Its payments go back to the pool." }} successMessage="Settlement rejected">
                    Reject
                  </ActionButton>
                )}
              </div>
            </CardContent>
          </Card>
          {attempts.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Paystack transfers</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {[...attempts].reverse().map((t) => (
                  <div key={t.reference} className="space-y-1 border-b pb-3 last:border-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs break-all">{t.reference}</span>
                      <StatusBadge status={t.status} />
                    </div>
                    <p className="text-muted-foreground">
                      {formatNaira(t.amountKobo)}
                      {t.accountLast4 ? ` to •••• ${t.accountLast4}` : ""} · {formatDate(t.initiatedAt, true)} · {who(t.initiatedBy)}
                    </p>
                    {t.message && <p className="text-xs text-muted-foreground">{t.message}</p>}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          <Link href={`/admin/audit-logs?entityId=${id}`} className="block text-sm text-primary hover:underline">
            Audit history
          </Link>
        </aside>
      </div>
    </>
  );
}
