import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent } from "@/components/ui/card";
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
    </>
  );
}
