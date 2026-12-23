import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isValidObjectId } from "mongoose";
import { ExternalLink, FileText } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { ActionButton } from "@/components/shared/action-button";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderForAdmin, verificationChecklist } from "@/modules/provider/service";
import { DOCUMENT_LABELS, type DocumentKind } from "@/modules/provider/constants";
import { StorageListing, StorageLocation } from "@/modules/storage/model";
import { formatDate, humanize } from "@/lib/utils";

export const metadata: Metadata = { title: "Provider review" };

export default async function AdminProviderDetail({ params }: PageProps<"/admin/providers/[id]">) {
  await requirePageUser(["admin"]);
  const { id } = await params;
  if (!isValidObjectId(id)) notFound();
  const p = await getProviderForAdmin(id).catch(() => null);
  if (!p) notFound();
  const [locations, listings] = await Promise.all([StorageLocation.find({ provider: p._id }).lean(), StorageListing.countDocuments({ provider: p._id, status: "approved" })]);
  const check = verificationChecklist(p);
  const endpoint = `/api/admin/providers/${id}/decision`;

  return (
    <>
      <PageHeader title={p.displayName} description={`${humanize(p.providerType)} provider · joined ${formatDate(p.createdAt)}`} actions={<StatusBadge status={p.status} />} />
      {!check.ready && p.status === "pending" && (
        <Alert tone="warning" className="mb-4">
          Missing: {check.missingDocuments.map((d) => humanize(d)).join(", ") || "bank details"}
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-sm">
              <Row k="Contact" v={`${p.userInfo?.name ?? "—"} · ${p.userInfo?.email ?? ""}`} />
              <Row k="Phone" v={p.phone} />
              {p.providerType === "business" && <Row k="Business name" v={p.businessName ?? "—"} />}
              {p.providerType === "business" && <Row k="CAC number" v={p.cacNumber ?? "—"} />}
              <Row k="Address" v={[p.address, p.city, p.state].filter(Boolean).join(", ")} />
              <Row k="Bank" v={p.bank ? `${p.bank.bankName} · ${p.bank.accountName} · ••••${p.bank.accountNumberLast4}` : "Not provided"} />
              <Row k="Submitted" v={formatDate(p.submittedAt, true)} />
              <Row k="Locations" v={String(locations.length)} />
              <Row k="Live listings" v={String(listings)} />
              {p.reviewNote && <Row k="Last review note" v={p.reviewNote} />}
            </dl>
            {p.bio && <p className="mt-4 whitespace-pre-line text-sm text-muted-foreground">{p.bio}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Verification documents</CardTitle>
          </CardHeader>
          <CardContent>
            {p.documents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No documents uploaded.</p>
            ) : (
              <ul className="divide-y rounded-lg border text-sm">
                {p.documents.map((d: { _id: { toString(): string }; kind: string; originalName?: string | null; uploadedAt: Date }) => (
                  <li key={d._id.toString()} className="flex items-center gap-3 p-3">
                    <FileText className="size-4 text-muted-foreground" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{DOCUMENT_LABELS[d.kind as DocumentKind]?.split(" (")[0] ?? d.kind}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {d.originalName} · {formatDate(d.uploadedAt)}
                      </p>
                    </div>
                    <Link href={`/api/admin/providers/${id}/documents/${d._id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                      View <ExternalLink className="size-3" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-muted-foreground">Links open a signed URL valid for 5 minutes. Each view is recorded in the audit log.</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        {p.status === "pending" && (
          <>
            <ActionButton endpoint={endpoint} body={{ decision: "approve" }} confirm={{ title: `Approve ${p.displayName}?`, description: "They'll be able to submit listings for review.", confirmLabel: "Approve" }} successMessage="Provider approved" disabled={!check.ready}>
              Approve provider
            </ActionButton>
            <ActionButton endpoint={endpoint} body={{ decision: "reject" }} variant="outline" confirm={{ title: "Reject application", confirmLabel: "Reject" }} reason={{ label: "Reason (shared with the provider)", required: true }} successMessage="Application rejected">
              Reject
            </ActionButton>
          </>
        )}
        {(p.status === "approved" || p.status === "pending") && (
          <ActionButton endpoint={endpoint} body={{ decision: "suspend" }} variant="destructive" confirm={{ title: "Suspend provider", description: "All their listings will be hidden immediately.", confirmLabel: "Suspend" }} reason={{ label: "Reason (shared with the provider)", required: true }} successMessage="Provider suspended">
            Suspend
          </ActionButton>
        )}
        {p.status === "suspended" && (
          <ActionButton endpoint={endpoint} body={{ decision: "reinstate" }} confirm={{ title: "Reinstate provider?", description: "Their listings stay hidden until each is reinstated or re-reviewed.", confirmLabel: "Reinstate" }} successMessage="Provider reinstated">
            Reinstate
          </ActionButton>
        )}
      </div>
    </>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{k}</dt>
      <dd>{v}</dd>
    </>
  );
}
