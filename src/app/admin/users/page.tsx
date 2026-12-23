import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { oneOf, pageParam, sp } from "@/lib/search-params";
import { formatDate, humanize } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { USER_ROLES, USER_STATUSES } from "@/modules/user/model";
import { listUsersForAdmin } from "@/modules/user/admin";

export const metadata: Metadata = { title: "Users" };

export default async function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  await requirePageUser(["admin"]);
  const q = await searchParams;
  const deletion = sp(q.deletion) === "1";
  const role = oneOf(q.role, USER_ROLES);
  const status = oneOf(q.status, USER_STATUSES);
  const search = sp(q.q)?.trim().slice(0, 100) || undefined;
  const page = pageParam(q.page);
  const { items, total, pageSize, deletionRequests } = await listUsersForAdmin({ role, status, q: search, deletion }, page);
  return (
    <>
      <PageHeader title="Users" description="Customers, providers and administrators. Suspending an account signs it out everywhere." />
      <form className="mb-4 flex max-w-md gap-2" role="search">
        <Input name="q" defaultValue={search} placeholder="Name, email or phone" aria-label="Search users" />
        {role && <input type="hidden" name="role" value={role} />}
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      <div className="flex flex-wrap gap-4">
        <FilterTabs basePath="/admin/users" param="role" current={deletion ? "-" : role} options={[{ label: "Everyone" }, ...USER_ROLES.map((r) => ({ value: r, label: humanize(r) + "s" }))]} />
        <FilterTabs basePath="/admin/users" param="status" current={status} options={[{ value: "suspended", label: "Suspended" }, { value: "deleted", label: "Deleted" }]} />
        <FilterTabs basePath="/admin/users" param="deletion" current={deletion ? "1" : undefined} options={[{ value: "1", label: "Deletion requests", count: deletionRequests }]} />
      </div>
      {items.length === 0 ? (
        <EmptyState icon={Users} title="No users found" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>User</TH>
              <TH>Role</TH>
              <TH>Status</TH>
              <TH>Joined</TH>
              <TH>Last sign-in</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((u) => (
              <TR key={u._id.toString()}>
                <TD>
                  <Link href={`/admin/users/${u._id}`} className="font-medium text-primary hover:underline">
                    {u.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {u.email}
                    {u.phone ? ` · ${u.phone}` : ""}
                  </span>
                </TD>
                <TD className="text-sm">{humanize(u.role)}</TD>
                <TD>
                  <StatusBadge status={u.status} />
                  {u.deletionRequestedAt && u.status !== "deleted" && (
                    <Badge tone="warning" className="ml-1">
                      Deletion requested
                    </Badge>
                  )}
                </TD>
                <TD className="text-sm">{formatDate(u.createdAt)}</TD>
                <TD className="text-sm">{u.lastLoginAt ? formatDate(u.lastLoginAt, true) : "Never"}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/admin/users" page={page} pageSize={pageSize} total={total} params={{ role, status, q: search, deletion: deletion ? "1" : undefined }} />
    </>
  );
}
