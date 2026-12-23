import type { Metadata } from "next";
import { CreditCard } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { ActionButton } from "@/components/shared/action-button";
import { RefundDialog } from "@/components/admin/refund-dialog";
import { PAYMENT_PURPOSE_LABELS } from "@/components/booking/booking-labels";
import { formatNaira } from "@/lib/money";
import { oneOf, pageParam, sp } from "@/lib/search-params";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { Payment, PAYMENT_STATUSES } from "@/modules/payment/model";
import { listPaymentsForAdmin, refundableKobo } from "@/modules/payment/service";

export const metadata: Metadata = { title: "Payments" };

export default async function AdminPaymentsPage({ searchParams }: PageProps<"/admin/payments">) {
  await requirePageUser(["admin"]);
  const q = await searchParams;
  const review = sp(q.review) === "1";
  const status = review ? undefined : oneOf(q.status, PAYMENT_STATUSES);
  const page = pageParam(q.page);
  const [{ items, total, pageSize }, reviewCount] = await Promise.all([listPaymentsForAdmin({ status, review }, page), Payment.countDocuments({ requiresManualReview: true })]);
  return (
    <>
      <PageHeader title="Payments" description="Paystack payments. A booking is only marked paid after Paystack confirms it (webhook or server-side verification)." />
      <div className="flex flex-wrap gap-4">
        <FilterTabs
          basePath="/admin/payments"
          current={review ? "review" : status}
          options={[{ label: "All" }, { value: "success", label: "Successful" }, { value: "pending", label: "Pending" }, { value: "failed", label: "Failed" }, { value: "partially_refunded", label: "Part refunded" }, { value: "refunded", label: "Refunded" }]}
        />
        <FilterTabs basePath="/admin/payments" param="review" current={review ? "1" : undefined} options={[{ value: "1", label: "Needs review", count: reviewCount }]} />
      </div>
      {items.length === 0 ? (
        <EmptyState icon={CreditCard} title="No payments here" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Payment</TH>
              <TH>Customer / provider</TH>
              <TH className="text-right">Amount</TH>
              <TH className="text-right">Commission</TH>
              <TH>Status</TH>
              <TH>Actions</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((p) => {
              const customer = p.customer as unknown as { name: string; email: string } | null;
              const provider = p.provider as unknown as { displayName: string } | null;
              const booking = p.booking as unknown as { reference: string } | null;
              const refunds = p.refunds as { status: string; amountKobo: number }[];
              const left = refundableKobo(p);
              return (
                <TR key={p._id.toString()}>
                  <TD>
                    <p className="font-mono text-xs">{p.reference}</p>
                    <p className="text-xs text-muted-foreground">
                      {PAYMENT_PURPOSE_LABELS[p.purpose]}
                      {p.cycleNumber ? ` ${p.cycleNumber}` : ""} · {booking?.reference} · {formatDate(p.paidAt ?? p.createdAt, true)}
                    </p>
                    {p.requiresManualReview && <p className="mt-1 max-w-sm text-xs font-medium text-amber-700">Review: {p.reviewReason}</p>}
                  </TD>
                  <TD className="text-sm">
                    {customer?.name}
                    <span className="block text-xs text-muted-foreground">{customer?.email}</span>
                    <span className="block text-xs text-muted-foreground">→ {provider?.displayName}</span>
                  </TD>
                  <TD className="text-right tabular-nums">
                    {formatNaira(p.amountKobo)}
                    {p.logisticsAmountKobo > 0 && <span className="block text-xs text-muted-foreground">incl. {formatNaira(p.logisticsAmountKobo)} transport</span>}
                    {p.refundedKobo > 0 && <span className="block text-xs text-muted-foreground">{formatNaira(p.refundedKobo)} refunded</span>}
                  </TD>
                  <TD className="text-right tabular-nums">{formatNaira(p.commissionKobo)}</TD>
                  <TD>
                    <StatusBadge status={p.status} />
                    {refunds.some((r) => r.status === "pending") && <span className="block text-xs text-muted-foreground">Refund pending</span>}
                  </TD>
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      {p.status === "pending" && (
                        <ActionButton endpoint={`/api/admin/payments/${p._id}/verify`} size="sm" variant="outline" successMessage="Checked with Paystack">
                          Check with Paystack
                        </ActionButton>
                      )}
                      {(p.status === "success" || p.status === "partially_refunded") && left.total > 0 && (
                        <RefundDialog paymentId={p._id.toString()} reference={p.reference} storageKobo={Math.min(left.storage, left.total)} logisticsKobo={Math.min(left.logistics, left.total)} />
                      )}
                      {p.requiresManualReview && (
                        <ActionButton endpoint={`/api/admin/payments/${p._id}/review`} size="sm" variant="ghost" reason={{ label: "How was this resolved?", required: true }} confirm={{ title: "Mark review as resolved" }} successMessage="Marked resolved">
                          Resolve
                        </ActionButton>
                      )}
                    </div>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/admin/payments" page={page} pageSize={pageSize} total={total} params={{ status, review: review ? "1" : undefined }} />
    </>
  );
}
