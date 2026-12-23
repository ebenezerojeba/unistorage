import type { Metadata } from "next";
import Link from "next/link";
import { CreditCard } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { Pagination } from "@/components/shared/filter-tabs";
import { PAYMENT_PURPOSE_LABELS } from "@/components/booking/booking-labels";
import { formatNaira } from "@/lib/money";
import { pageParam } from "@/lib/search-params";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { listCustomerPayments } from "@/modules/payment/service";

export const metadata: Metadata = { title: "Payments" };

export default async function CustomerPaymentsPage({ searchParams }: PageProps<"/customer/payments">) {
  const user = await requirePageUser(["customer"]);
  const page = pageParam((await searchParams).page);
  const { items, total, pageSize } = await listCustomerPayments(user.id, page);
  return (
    <>
      <PageHeader title="Payments" description="Every payment attempt for your bookings, processed securely by Paystack." />
      {items.length === 0 ? (
        <EmptyState icon={CreditCard} title="No payments yet" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Date</TH>
              <TH>For</TH>
              <TH>Reference</TH>
              <TH className="text-right">Amount</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((p) => {
              const booking = p.booking as unknown as { _id: string; reference: string } | null;
              return (
                <TR key={p._id.toString()}>
                  <TD className="text-sm">{formatDate(p.paidAt ?? p.createdAt, true)}</TD>
                  <TD>
                    {PAYMENT_PURPOSE_LABELS[p.purpose]}
                    {p.cycleNumber ? ` (month ${p.cycleNumber})` : ""}
                    {booking && (
                      <Link href={`/customer/bookings/${booking._id}`} className="block text-xs text-primary hover:underline">
                        {booking.reference}
                      </Link>
                    )}
                  </TD>
                  <TD className="font-mono text-xs">{p.reference}</TD>
                  <TD className="text-right tabular-nums">
                    {formatNaira(p.amountKobo)}
                    {p.refundedKobo > 0 && <span className="block text-xs text-muted-foreground">{formatNaira(p.refundedKobo)} refunded</span>}
                  </TD>
                  <TD>
                    <StatusBadge status={p.status} />
                    {p.card?.last4 && <span className="block text-xs text-muted-foreground">Card •••• {p.card.last4}</span>}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/customer/payments" page={page} pageSize={pageSize} total={total} />
    </>
  );
}
