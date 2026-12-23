import type { Metadata } from "next";
import Link from "next/link";
import { Landmark } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { formatNaira } from "@/lib/money";
import { oneOf, pageParam } from "@/lib/search-params";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { SETTLEMENT_STATUSES } from "@/modules/settlement/model";
import { listSettlementsForAdmin, providersWithUnsettledEarnings } from "@/modules/settlement/service";

export const metadata: Metadata = { title: "Settlements" };

export default async function AdminSettlementsPage({ searchParams }: PageProps<"/admin/settlements">) {
  await requirePageUser(["admin"]);
  const q = await searchParams;
  const status = oneOf(q.status, SETTLEMENT_STATUSES);
  const page = pageParam(q.page);
  const [{ items, total, pageSize, counts }, waiting] = await Promise.all([listSettlementsForAdmin({ status }, page), providersWithUnsettledEarnings()]);
  return (
    <>
      <PageHeader title="Settlements" description="Provider payouts: drafted from received storage payments, approved, then marked paid once the bank transfer is sent." />
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Earnings not yet settled</CardTitle>
        </CardHeader>
        <CardContent>
          {waiting.length === 0 ? (
            <p className="text-sm text-muted-foreground">Every provider is settled up.</p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Provider</TH>
                  <TH className="text-right">Payments</TH>
                  <TH className="text-right">Earnings before refunds</TH>
                  <TH>Oldest payment</TH>
                  <TH />
                </tr>
              </THead>
              <TBody>
                {waiting.map((w) => (
                  <TR key={w.providerId}>
                    <TD className="text-sm">
                      {w.displayName} {w.status && w.status !== "approved" && <StatusBadge status={w.status} />}
                    </TD>
                    <TD className="text-right tabular-nums">{w.count}</TD>
                    <TD className="text-right tabular-nums">{formatNaira(w.earningKobo)}</TD>
                    <TD className="text-sm">{formatDate(w.oldest)}</TD>
                    <TD className="text-right">
                      <Link href={`/admin/settlements/new?provider=${w.providerId}`} className="text-sm text-primary hover:underline">
                        Prepare settlement
                      </Link>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <FilterTabs
        basePath="/admin/settlements"
        current={status}
        options={[{ label: "All" }, ...SETTLEMENT_STATUSES.map((s) => ({ value: s, label: s === "pending" ? "Awaiting approval" : s === "approved" ? "Ready to pay" : s[0]!.toUpperCase() + s.slice(1), count: counts[s] }))]}
      />
      {items.length === 0 ? (
        <EmptyState icon={Landmark} title="No settlements here" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Settlement</TH>
              <TH>Provider</TH>
              <TH>Period</TH>
              <TH className="text-right">Payout</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((s) => (
              <TR key={s._id.toString()}>
                <TD>
                  <Link href={`/admin/settlements/${s._id}`} className="font-mono text-xs text-primary hover:underline">
                    {s.reference}
                  </Link>
                </TD>
                <TD className="text-sm">{(s.provider as unknown as { displayName: string } | null)?.displayName}</TD>
                <TD className="text-sm">
                  {formatDate(s.periodStart)} – {formatDate(s.periodEnd)}
                </TD>
                <TD className="text-right tabular-nums">{formatNaira(s.payoutKobo)}</TD>
                <TD>
                  <StatusBadge status={s.status} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/admin/settlements" page={page} pageSize={pageSize} total={total} params={{ status }} />
    </>
  );
}
