import { idParam, json, route } from "@/lib/http";
import { notFound } from "@/lib/errors";
import { requireAdmin } from "@/modules/auth/session";
import { Payment } from "@/modules/payment/model";
import { verifyAndApply } from "@/modules/payment/service";

/** Re-check a payment with Paystack (e.g. a missed webhook). */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  await requireAdmin();
  const p = await Payment.findById(await idParam(params)).select("reference").lean();
  if (!p) throw notFound("Payment not found");
  const r = await verifyAndApply(p.reference);
  return json({ outcome: r.outcome });
});
