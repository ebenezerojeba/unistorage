import type { Metadata } from "next";
import Link from "next/link";
import { FileClock } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Pagination } from "@/components/shared/filter-tabs";
import { pageParam, sp } from "@/lib/search-params";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { auditFilterSchema } from "@/modules/admin/schemas";
import { ENTITY_PATHS, searchAuditLogs } from "@/modules/admin/audit-query";

export const metadata: Metadata = { title: "Audit logs" };

export default async function AuditLogsPage({ searchParams }: PageProps<"/admin/audit-logs">) {
  await requirePageUser(["admin"]);
  const q = await searchParams;
  const parsed = auditFilterSchema.safeParse({ action: sp(q.action) || undefined, entityType: sp(q.entityType) || undefined, entityId: sp(q.entityId) || undefined, actor: sp(q.actor) || undefined });
  const filter = parsed.success ? parsed.data : {};
  const page = pageParam(q.page);
  const { items, total, pageSize, entityTypes } = await searchAuditLogs(filter, page);
  return (
    <>
      <PageHeader title="Audit logs" description="Every sensitive action: approvals, payments, refunds, releases, settings, settlements and access to private data." />
      <form className="mb-4 grid gap-3 sm:grid-cols-5 sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="al-action">Action starts with</Label>
          <Input id="al-action" name="action" defaultValue={filter.action} placeholder="e.g. payment." />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="al-type">Record type</Label>
          <Select id="al-type" name="entityType" defaultValue={filter.entityType ?? ""}>
            <option value="">Any</option>
            {entityTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="al-id">Record id</Label>
          <Input id="al-id" name="entityId" defaultValue={filter.entityId} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="al-actor">Done by (name or email)</Label>
          <Input id="al-actor" name="actor" defaultValue={filter.actor} />
        </div>
        <Button type="submit" variant="outline">
          Filter
        </Button>
      </form>
      {items.length === 0 ? (
        <EmptyState icon={FileClock} title="No matching entries" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>When</TH>
              <TH>Who</TH>
              <TH>Action</TH>
              <TH>Record</TH>
              <TH>Details</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((a) => {
              const actor = a.actor as unknown as { name: string; email: string } | null;
              const base = ENTITY_PATHS[a.entityType];
              return (
                <TR key={a._id.toString()}>
                  <TD className="whitespace-nowrap text-xs">{formatDate(a.createdAt, true)}</TD>
                  <TD className="text-sm">
                    {actor ? actor.name : <span className="capitalize">{a.actorRole}</span>}
                    {actor && <span className="block text-xs text-muted-foreground">{a.actorRole} · {actor.email}</span>}
                    {a.ip && <span className="block text-xs text-muted-foreground">{a.ip}</span>}
                  </TD>
                  <TD className="font-mono text-xs">{a.action}</TD>
                  <TD className="text-xs">
                    {a.entityType}
                    {a.entityId && (
                      <span className="block font-mono">
                        {base ? (
                          <Link href={`${base}/${a.entityId}`} className="text-primary hover:underline">
                            {a.entityId}
                          </Link>
                        ) : (
                          a.entityId
                        )}
                      </span>
                    )}
                  </TD>
                  <TD className="max-w-md text-sm">
                    {a.summary}
                    {a.metadata && Object.keys(a.metadata).length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs text-muted-foreground">More</summary>
                        <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted p-2 text-xs">{JSON.stringify(a.metadata, null, 2)}</pre>
                      </details>
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/admin/audit-logs" page={page} pageSize={pageSize} total={total} params={{ ...filter }} />
    </>
  );
}
