import { z } from "zod";
import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { resolvePaymentReview } from "@/modules/payment/service";

const body = z.object({ reason: z.string().trim().min(3, "Say how this was resolved").max(400) });

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { reason } = await parseJson(req, body);
  await resolvePaymentReview(admin, await idParam(params), reason);
  return json({ ok: true });
});
