import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatNaira } from "@/lib/money";
import { formatDate, formatPercentBps } from "@/lib/utils";

export type SettlementLine = {
  reference: string;
  bookingReference?: string;
  paidAt: Date | string;
  commissionBps: number;
  grossKobo: number;
  refundKobo: number;
  commissionKobo: number;
  netKobo: number;
};
export type SettlementTotals = { grossKobo: number; refundsKobo: number; commissionKobo: number; clawbackKobo: number; payoutKobo: number };

/** Per-payment breakdown of a payout plus the totals. Shared by the preview and the detail page. */
export function SettlementBreakdown({ lines, adjustments, totals }: { lines: SettlementLine[]; adjustments: { paymentReference: string; amountKobo: number }[]; totals: SettlementTotals }) {
  return (
    <div className="space-y-4">
      <Table>
        <THead>
          <tr>
            <TH>Payment</TH>
            <TH>Paid</TH>
            <TH className="text-right">Storage</TH>
            <TH className="text-right">Refunded</TH>
            <TH className="text-right">Commission</TH>
            <TH className="text-right">To provider</TH>
          </tr>
        </THead>
        <TBody>
          {lines.map((l) => (
            <TR key={l.reference}>
              <TD>
                <p className="font-mono text-xs">{l.reference}</p>
                {l.bookingReference && <p className="text-xs text-muted-foreground">{l.bookingReference}</p>}
              </TD>
              <TD className="text-sm">{formatDate(l.paidAt)}</TD>
              <TD className="text-right tabular-nums">{formatNaira(l.grossKobo)}</TD>
              <TD className="text-right tabular-nums">{l.refundKobo ? `−${formatNaira(l.refundKobo)}` : "—"}</TD>
              <TD className="text-right tabular-nums">
                −{formatNaira(l.commissionKobo)}
                <span className="block text-xs text-muted-foreground">{formatPercentBps(l.commissionBps)}</span>
              </TD>
              <TD className="text-right font-medium tabular-nums">{formatNaira(l.netKobo)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {adjustments.length > 0 && (
        <div className="text-sm">
          <p className="font-medium">Recovered from earlier payouts (refunds made after they were paid)</p>
          <ul className="mt-1 space-y-0.5 text-muted-foreground">
            {adjustments.map((a, i) => (
              <li key={`${a.paymentReference}-${i}`} className="flex justify-between">
                <span className="font-mono text-xs">{a.paymentReference}</span>
                <span className="tabular-nums">−{formatNaira(a.amountKobo)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <dl className="ml-auto max-w-xs space-y-1 text-sm">
        <Row label="Storage payments" value={formatNaira(totals.grossKobo)} />
        <Row label="Refunded to customers" value={`−${formatNaira(totals.refundsKobo)}`} />
        <Row label="STORESPACE commission" value={`−${formatNaira(totals.commissionKobo)}`} />
        {totals.clawbackKobo > 0 && <Row label="Recovered refunds" value={`−${formatNaira(totals.clawbackKobo)}`} />}
        <div className="flex justify-between border-t pt-1 font-semibold">
          <dt>Payout</dt>
          <dd className="tabular-nums">{formatNaira(totals.payoutKobo)}</dd>
        </div>
      </dl>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
