import { idParam, json, parseJson, route } from "@/lib/http";
import { nairaToKobo } from "@/lib/money";
import { requireAdmin } from "@/modules/auth/session";
import { refundSchema } from "@/modules/booking/schemas";
import { refundPayment } from "@/modules/payment/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { amount, reason, portion, disputeId } = await parseJson(req, refundSchema);
  return json(await refundPayment(admin, await idParam(params), { amountKobo: amount ? nairaToKobo(amount) : undefined, reason, portion, disputeId }));
});
