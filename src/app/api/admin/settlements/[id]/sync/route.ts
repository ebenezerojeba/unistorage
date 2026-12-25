import { idParam, json, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { syncSettlementPayout } from "@/modules/settlement/payout";

/** Check the payout's status with Paystack now. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const admin = await requireAdmin();
  const res = await syncSettlementPayout(await idParam(params), { id: admin.id, role: "admin" });
  return json(res ?? { status: "unchanged" });
});
