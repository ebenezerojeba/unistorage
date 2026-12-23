import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatNaira } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import { DISPUTE_CATEGORY_LABELS, type DisputeCategory } from "@/modules/dispute/constants";
import { DisputeMessageForm } from "./message-form";
import { Gavel } from "lucide-react";

type Message = { author: string; role: string; body: string; at: Date | string };
export type DisputeDetail = {
  id: string;
  reference: string;
  status: string;
  category: DisputeCategory;
  subject: string;
  description: string;
  raisedBy: string;
  raisedByRole: string;
  resolution?: string | null;
  resolvedAt?: Date | null;
  refundIssuedKobo: number;
  createdAt: Date;
  items: { id: string; inventoryRef: string; name: string; status: string }[];
  messages: Message[];
};

/** The report, its items and the conversation. Shared by the customer, provider and admin pages. */
export function DisputeView({ d, canReply }: { d: DisputeDetail; canReply: boolean }) {
  const closed = d.status === "resolved" || d.status === "rejected";
  return (
    <div className="space-y-6">
      {closed && (
        <Alert tone={d.status === "resolved" ? "success" : "info"} title={d.status === "resolved" ? `Resolved ${formatDate(d.resolvedAt, true)}` : `Closed ${formatDate(d.resolvedAt, true)}`}>
          {d.resolution}
          {d.refundIssuedKobo > 0 && <p className="mt-1">Refunds issued: {formatNaira(d.refundIssuedKobo)}.</p>}
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{d.subject}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {DISPUTE_CATEGORY_LABELS[d.category]} · reported by {d.raisedBy} ({d.raisedByRole}) · {formatDate(d.createdAt, true)}
          </p>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="whitespace-pre-line">{d.description}</p>
          {d.items.length > 0 && (
            <div>
              <p className="font-medium">Items involved</p>
              <ul className="mt-1 space-y-1">
                {d.items.map((i) => (
                  <li key={i.id} className="flex items-center gap-2">
                    <span className="font-mono text-xs">{i.inventoryRef}</span> {i.name} <StatusBadge status={i.status} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Conversation</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {d.messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">No replies yet.</p>
          ) : (
            <ol className="space-y-3">
              {d.messages.map((m, i) => (
                <li key={i} className={`rounded-md border p-3 text-sm ${m.role === "admin" ? "bg-secondary/50" : ""}`}>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{m.author}</span> · {formatDate(m.at, true)}
                  </p>
                  <p className="mt-1 whitespace-pre-line">{m.body}</p>
                </li>
              ))}
            </ol>
          )}
          {canReply && !closed && <DisputeMessageForm disputeId={d.id} />}
        </CardContent>
      </Card>
    </div>
  );
}

type Row = { _id: { toString(): string }; reference: string; subject: string; status: string; category: DisputeCategory; raisedByRole: string; createdAt: Date; booking?: unknown };

export function DisputeTable({ items, base }: { items: Row[]; base: string }) {
  if (items.length === 0) return <EmptyState icon={Gavel} title="No problem reports" description="Reports about bookings show up here." />;
  return (
    <Table>
      <THead>
        <tr>
          <TH>Report</TH>
          <TH>Booking</TH>
          <TH>Raised by</TH>
          <TH>Opened</TH>
          <TH>Status</TH>
        </tr>
      </THead>
      <TBody>
        {items.map((d) => (
          <TR key={d._id.toString()}>
            <TD>
              <Link href={`${base}/${d._id}`} className="font-medium text-primary hover:underline">
                {d.subject}
              </Link>
              <span className="block text-xs text-muted-foreground">
                <span className="font-mono">{d.reference}</span> · {DISPUTE_CATEGORY_LABELS[d.category]}
              </span>
            </TD>
            <TD className="font-mono text-xs">{(d.booking as { reference?: string } | null)?.reference}</TD>
            <TD className="text-sm capitalize">{d.raisedByRole}</TD>
            <TD className="text-sm">{formatDate(d.createdAt)}</TD>
            <TD>
              <StatusBadge status={d.status} />
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
