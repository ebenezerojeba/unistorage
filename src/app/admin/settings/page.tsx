import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionButton } from "@/components/shared/action-button";
import { transfersEnabled } from "@/lib/paystack";
import { SettingsForm } from "@/components/admin/settings-form";
import { koboToNairaString } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getSettings } from "@/modules/admin/settings";
import { User } from "@/modules/user/model";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettingsPage() {
  await requirePageUser(["admin"]);
  const s = await getSettings();
  const by = s.updatedBy ? await User.findById(s.updatedBy).select("name").lean() : null;
  const bps = s.commissionBps;
  return (
    <>
      <PageHeader title="Platform settings" description={by ? `Last changed by ${by.name} on ${formatDate(s.updatedAt, true)}. Every change is in the audit log.` : "Every change is recorded in the audit log."} />
      <Card>
        <CardContent className="pt-6">
          <SettingsForm
            initial={{
              commissionPercent: bps % 100 === 0 ? String(bps / 100) : `${Math.trunc(bps / 100)}.${String(bps % 100).padStart(2, "0").replace(/0$/, "")}`,
              pickupFee: koboToNairaString(s.pickupFeeKobo),
              returnDeliveryFee: koboToNairaString(s.returnDeliveryFeeKobo),
              bookingHoldMinutes: String(s.bookingHoldMinutes),
              collectionCodeTtlMinutes: String(s.collectionCodeTtlMinutes),
              settlementHoldDays: String(s.settlementHoldDays ?? 7),
            }}
          />
        </CardContent>
      </Card>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Provider payouts</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            Automatic payouts through Paystack are <strong>{transfersEnabled() ? "on" : "off"}</strong>
            {transfersEnabled() ? "." : " (set PAYSTACK_TRANSFERS_ENABLED=true on the server to turn them on)."}
          </p>
          <p>
            Two-person rule: <strong>{s.payoutsRequireSecondAdmin ? "on" : "off"}</strong>.{" "}
            {s.payoutsRequireSecondAdmin
              ? "The administrator who drafted a settlement can't send it."
              : "Any administrator can draft and send the same settlement. Turn this on once you have a second administrator."}
          </p>
          <ActionButton
            endpoint="/api/admin/settings/payouts"
            method="PATCH"
            body={{ requireSecondAdmin: !s.payoutsRequireSecondAdmin }}
            size="sm"
            variant="outline"
            confirm={
              s.payoutsRequireSecondAdmin
                ? { title: "Turn off the two-person rule?", description: "One administrator will be able to draft and send a payout alone.", confirmLabel: "Turn off" }
                : { title: "Turn on the two-person rule?", description: "Payouts will need a different administrator from the one who drafted them.", confirmLabel: "Turn on" }
            }
            successMessage="Saved"
          >
            {s.payoutsRequireSecondAdmin ? "Turn off two-person rule" : "Turn on two-person rule"}
          </ActionButton>
        </CardContent>
      </Card>
    </>
  );
}
