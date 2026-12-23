import type { Metadata } from "next";
import { CheckCircle2, Circle } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/badge";
import { ProviderProfileForm } from "@/components/provider/profile-form";
import { BankDetailsForm } from "@/components/provider/bank-form";
import { DocumentsManager } from "@/components/provider/documents-manager";
import { ActionButton } from "@/components/shared/action-button";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderProfileForUser, verificationChecklist } from "@/modules/provider/service";
import { DOCUMENT_LABELS, requiredDocuments } from "@/modules/provider/constants";
import { toPlain } from "@/lib/utils";

export const metadata: Metadata = { title: "Provider verification" };

const STATUS_COPY = {
  draft: { tone: "info", text: "Complete the steps below, then submit for verification. Customers can't see you until you're approved." },
  pending: { tone: "warning", text: "Your application is under review. We'll notify you by email once an administrator has made a decision." },
  approved: { tone: "success", text: "You're verified. You can submit storage listings for review." },
  rejected: { tone: "error", text: "Your application needs changes. Update your details and resubmit." },
  suspended: { tone: "error", text: "Your provider account is suspended and your listings are hidden. Contact support." },
} as const;

export default async function OnboardingPage() {
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  const checklist = profile ? verificationChecklist(profile) : null;
  const status = (profile?.status ?? "draft") as keyof typeof STATUS_COPY;
  const copy = STATUS_COPY[status];

  return (
    <>
      <PageHeader title="Provider verification" description="We verify every provider to keep customers' belongings safe." actions={<StatusBadge status={status} />} />
      <Alert tone={copy.tone} className="mb-6">
        {copy.text}
        {profile?.reviewNote && (status === "rejected" || status === "suspended") && <p className="mt-1 font-medium">Reviewer note: {profile.reviewNote}</p>}
      </Alert>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>1. Your provider profile</CardTitle>
              <CardDescription>Shown to customers on your listings (address is only shared after booking).</CardDescription>
            </CardHeader>
            <CardContent>
              <ProviderProfileForm initial={profile ? toPlain(profile) : undefined} defaultPhone={user.phone} defaultName={user.name} />
            </CardContent>
          </Card>

          <Card aria-disabled={!profile}>
            <CardHeader>
              <CardTitle>2. Verification documents</CardTitle>
              <CardDescription>Stored privately. Only STORESPACE administrators can view them, and every view is logged.</CardDescription>
            </CardHeader>
            <CardContent>
              {profile ? (
                <DocumentsManager documents={toPlain(profile.documents)} required={requiredDocuments(profile.providerType)} locked={status === "pending" || status === "approved"} />
              ) : (
                <p className="text-sm text-muted-foreground">Save your profile first.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>3. Payout bank account</CardTitle>
              <CardDescription>Your settlements are paid here. The account number is encrypted and only the last 4 digits are shown.</CardDescription>
            </CardHeader>
            <CardContent>{profile ? <BankDetailsForm current={profile.bank ? toPlain(profile.bank) : undefined} /> : <p className="text-sm text-muted-foreground">Save your profile first.</p>}</CardContent>
          </Card>
        </div>

        <aside>
          <Card className="lg:sticky lg:top-6">
            <CardHeader>
              <CardTitle>Checklist</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Check done={!!profile} label="Profile saved" />
              {profile &&
                requiredDocuments(profile.providerType).map((k) => (
                  <Check key={k} done={!checklist!.missingDocuments.includes(k)} label={DOCUMENT_LABELS[k].split(" (")[0]!} />
                ))}
              <Check done={!!checklist?.hasBank} label="Bank account added" />
              {(status === "draft" || status === "rejected") && (
                <ActionButton endpoint="/api/provider/submit" className="mt-2 w-full" disabled={!checklist?.ready} successMessage="Submitted for verification">
                  Submit for verification
                </ActionButton>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}

function Check({ done, label }: { done: boolean; label: string }) {
  return (
    <p className="flex items-center gap-2">
      {done ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <Circle className="size-4 text-muted-foreground" aria-hidden />}
      <span className={done ? "" : "text-muted-foreground"}>{label}</span>
      <span className="sr-only">{done ? "(done)" : "(to do)"}</span>
    </p>
  );
}
