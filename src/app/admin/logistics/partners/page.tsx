import type { Metadata } from "next";
import Link from "next/link";
import { Truck } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { PartnerFormDialog } from "@/components/admin/partner-form-dialog";
import { requirePageUser } from "@/modules/auth/session";
import { listPartners } from "@/modules/logistics/service";
import { LogisticsRequest } from "@/modules/logistics/model";

export const metadata: Metadata = { title: "Logistics partners" };

export default async function AdminPartnersPage() {
  await requirePageUser(["admin"], "/admin/logistics/partners");
  const [partners, open] = await Promise.all([
    listPartners(),
    LogisticsRequest.aggregate<{ _id: unknown; n: number }>([{ $match: { status: { $in: ["assigned", "in_transit"] }, partner: { $ne: null } } }, { $group: { _id: "$partner", n: { $sum: 1 } } }]),
  ]);
  const openBy = new Map(open.map((o) => [String(o._id), o.n]));
  return (
    <>
      <PageHeader
        title="Logistics partners"
        description={undefined}
        actions={
          <div className="flex gap-2">
            <Link href="/admin/logistics" className="self-center text-sm text-primary underline">
              Back to jobs
            </Link>
            <PartnerFormDialog />
          </div>
        }
      />
      {partners.length === 0 ? (
        <EmptyState icon={Truck} title="No partners yet" description="Add the companies that do pickups and deliveries. You assign them to jobs from Logistics." />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Partner</TH>
              <TH>Phone</TH>
              <TH>Areas</TH>
              <TH>Vehicles</TH>
              <TH className="text-right">Open jobs</TH>
              <TH>Status</TH>
              <TH />
            </tr>
          </THead>
          <TBody>
            {partners.map((p) => (
              <TR key={p._id.toString()}>
                <TD>
                  <p className="font-medium">{p.name}</p>
                  {p.contactName && <p className="text-xs text-muted-foreground">{p.contactName}</p>}
                </TD>
                <TD className="text-sm">{p.phone}</TD>
                <TD className="text-sm">{p.coverageAreas?.length ? p.coverageAreas.join(", ") : "Anywhere"}</TD>
                <TD className="text-sm">{p.vehicleTypes?.join(", ") || "—"}</TD>
                <TD className="text-right">{openBy.get(p._id.toString()) ?? 0}</TD>
                <TD>{p.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</TD>
                <TD>
                  <PartnerFormDialog partner={{ id: p._id.toString(), name: p.name, contactName: p.contactName ?? undefined, phone: p.phone, email: p.email ?? undefined, coverageAreas: p.coverageAreas ?? [], vehicleTypes: p.vehicleTypes ?? [], isActive: p.isActive }} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
