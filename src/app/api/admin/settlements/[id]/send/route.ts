import { idParam, json, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { sendSettlementPayout } from "@/modules/settlement/payout";

export const maxDuration = 60;

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const admin = await requireAdmin();
  return json(await sendSettlementPayout(admin, await idParam(params)));
});
