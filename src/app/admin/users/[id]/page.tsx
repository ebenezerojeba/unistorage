import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ActionButton } from "@/components/shared/action-button";
import { formatNaira } from "@/lib/money";
import { formatDate, humanize } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getUserForAdmin } from "@/modules/user/admin";

export const metadata: Metadata = { title: "User" };

export default async function AdminUserPage({ params }: PageProps<"/admin/users/[id]">) {
  const { id } = await params;
  const admin = await requirePageUser(["admin"]);
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const data = await getUserForAdmin(id);
  if (!data) notFound();
  const { user: u, provider, bookings, payments, disputes, blockers } = data;
  const self = admin.id === id;
  const pendingDeletion = !!u.deletionRequestedAt && u.status !== "deleted";
  return (
    <>
      <PageHeader title={u.name} description={`${humanize(u.role)} · joined ${formatDate(u.createdAt)}`} actions={<StatusBadge status={u.status} />} />

      {u.status === "suspended" && (
        <Alert tone="warning" className="mb-6" title="Suspended">
          {u.suspendedReason}
        </Alert>
      )}
      {u.status === "deleted" && (
        <Alert tone="info" className="mb-6" title="Deleted">
          Personal details were removed on {formatDate(u.deletedAt, true)}. Booking and payment records are kept without them.
        </Alert>
      )}
      {pendingDeletion && (
        <Alert tone={blockers.length ? "warning" : "info"} className="mb-6" title={`Asked to delete their account on ${formatDate(u.deletionRequestedAt, true)}`}>
          {u.deletionRequestReason && <p>Reason given: {u.deletionRequestReason}</p>}
          {blockers.length ? (
            <>
              <p className="mt-1">This can&apos;t be done yet:</p>
              <ul className="ml-5 list-disc">
                {blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-1">Nothing is outstanding. Deleting removes their name, contact details, addresses, notifications and documents. Booking and payment records stay, anonymised.</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {!blockers.length && (
              <ActionButton endpoint={`/api/admin/users/${id}/deletion`} size="sm" variant="destructive" confirm={{ title: "Delete this account?", description: "This can't be undone.", confirmLabel: "Delete account" }} successMessage="Account deleted">
                Delete account
              </ActionButton>
            )}
            <ActionButton endpoint={`/api/admin/users/${id}/deletion/decline`} size="sm" variant="outline" reason={{ label: "Why can't it be deleted? (sent to the user)", required: true }} confirm={{ title: "Decline the deletion request" }} successMessage="Request declined">
              Decline
            </ActionButton>
          </div>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Bookings</CardTitle>
            </CardHeader>
            <CardContent>
              {bookings.length === 0 ? (
                <p className="text-sm text-muted-foreground">No bookings.</p>
              ) : (
                <Table>
                  <THead>
                    <tr>
                      <TH>Booking</TH>
                      <TH>As</TH>
                      <TH>Dates</TH>
                      <TH className="text-right">Total</TH>
                      <TH>Status</TH>
                    </tr>
                  </THead>
                  <TBody>
                    {bookings.map((b) => (
                      <TR key={b._id.toString()}>
                        <TD>
                          <Link href={`/admin/bookings/${b._id}`} className="font-mono text-xs text-primary hover:underline">
                            {b.reference}
                          </Link>
                        </TD>
                        <TD className="text-sm">{b.customer.toString() === id ? "Customer" : "Provider"}</TD>
                        <TD className="text-sm">
                          {formatDate(b.startDate)} – {formatDate(b.endDate)}
                        </TD>
                        <TD className="text-right tabular-nums">{formatNaira(b.pricing.totalKobo)}</TD>
                        <TD>
                          <StatusBadge status={b.status} />
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>
          {disputes.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Disputes</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {disputes.map((d) => (
                  <Link key={d._id.toString()} href={`/admin/disputes/${d._id}`} className="flex items-center justify-between gap-3 rounded-md border p-2 hover:bg-muted">
                    <span>
                      <span className="font-mono text-xs">{d.reference}</span> {d.subject}
                    </span>
                    <StatusBadge status={d.status} />
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
        <aside className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Account</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p>{u.email}</p>
              {u.phone && <p>{u.phone}</p>}
              <p className="text-muted-foreground">Email {u.emailVerifiedAt ? "verified" : "not verified"}</p>
              <p className="text-muted-foreground">Last sign-in: {u.lastLoginAt ? formatDate(u.lastLoginAt, true) : "never"}</p>
              <p className="text-muted-foreground">Paid {formatNaira(payments.paid)} over {payments.count} payment(s){payments.refunded ? `, ${formatNaira(payments.refunded)} refunded` : ""}</p>
              {provider && (
                <p className="pt-2">
                  Provider profile:{" "}
                  <Link href={`/admin/providers/${provider._id}`} className="text-primary hover:underline">
                    {provider.displayName}
                  </Link>{" "}
                  <StatusBadge status={provider.status} />
                </p>
              )}
              {!self && u.status === "active" && (
                <div className="pt-3">
                  <ActionButton
                    endpoint={`/api/admin/users/${id}/suspend`}
                    size="sm"
                    variant="destructive"
                    reason={{ label: "Reason (recorded in the audit log)", required: true }}
                    confirm={{ title: `Suspend ${u.name}?`, description: u.role === "provider" ? "They'll be signed out, and their provider profile and listings are suspended too." : "They'll be signed out everywhere and can't sign in." }}
                    successMessage="Account suspended"
                  >
                    Suspend account
                  </ActionButton>
                </div>
              )}
              {u.status === "suspended" && (
                <div className="pt-3">
                  <ActionButton endpoint={`/api/admin/users/${id}/reactivate`} size="sm" variant="outline" confirm={{ title: `Reactivate ${u.name}?`, description: u.role === "provider" ? "They can sign in again. Reinstate their provider profile separately." : undefined }} successMessage="Account reactivated">
                    Reactivate
                  </ActionButton>
                </div>
              )}
              <p className="pt-3">
                <Link href={`/admin/audit-logs?entityId=${id}`} className="text-primary hover:underline">
                  Audit history
                </Link>
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}
