import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/shared/action-button";
import { AccountProfileForm } from "@/components/account/account-profile-form";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { DeletionRequestButton } from "@/components/account/deletion-request";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getAccount } from "@/modules/user/service";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requirePageUser(undefined, "/account");
  const account = await getAccount(user.id);

  return (
    <>
      <PageHeader title="Account" description="Manage your profile, security and personal data." />
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <AccountProfileForm initial={{ name: account.name, phone: account.phone ?? "", marketingOptIn: !!account.consent?.marketingOptIn }} email={account.email} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Password</CardTitle>
            <CardDescription>Changing your password signs you out on every other device.</CardDescription>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Signed-in devices</CardTitle>
            <CardDescription>If you signed in on a shared or lost device, sign out everywhere else.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <ActionButton endpoint="/api/account/sessions" method="DELETE" body={{ includeCurrent: false }} variant="outline" successMessage="Signed out of all other devices">
              Sign out of other devices
            </ActionButton>
            <ActionButton
              endpoint="/api/account/sessions"
              method="DELETE"
              body={{ includeCurrent: true }}
              variant="ghost"
              confirm={{ title: "Sign out everywhere?", description: "You'll be signed out on every device, including this one.", confirmLabel: "Sign out everywhere" }}
              successMessage="Signed out everywhere"
              redirectTo="/login"
            >
              Sign out everywhere
            </ActionButton>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Privacy &amp; data</CardTitle>
            <CardDescription>
              Your rights under the Nigeria Data Protection Act. Read our <Link href="/privacy" className="text-primary underline">privacy policy</Link>.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">Member since</dt>
                <dd>{formatDate(account.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Terms accepted</dt>
                <dd>{formatDate(account.consent?.termsAcceptedAt)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Privacy policy version</dt>
                <dd>{account.consent?.privacyPolicyVersion ?? "—"}</dd>
              </div>
            </dl>
            <div className="flex flex-wrap items-center gap-3 border-t pt-5">
              <Button asChild variant="outline">
                <a href="/api/account/export" download>
                  <Download aria-hidden /> Download my data
                </a>
              </Button>
              <p className="text-sm text-muted-foreground">A JSON file of your account, bookings, payments, belongings and notifications.</p>
            </div>
            <div className="border-t pt-5">
              {account.deletionRequestedAt ? (
                <Alert tone="warning" title={`Deletion requested on ${formatDate(account.deletionRequestedAt)}`}>
                  <p>Our team is reviewing your request and will contact you if anything needs to happen first.</p>
                  <div className="mt-3">
                    <ActionButton endpoint="/api/account/deletion" method="DELETE" size="sm" variant="outline" successMessage="Deletion request cancelled">
                      Cancel deletion request
                    </ActionButton>
                  </div>
                </Alert>
              ) : user.role === "admin" ? (
                <p className="text-sm text-muted-foreground">Administrator accounts are removed by another administrator.</p>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <DeletionRequestButton />
                  <p className="text-sm text-muted-foreground">We&apos;ll confirm before anything is deleted.</p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
