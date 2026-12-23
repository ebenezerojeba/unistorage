import { route, json, parseJson } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { pricingPlanSchema } from "@/modules/storage/schemas";
import { updatePricingPlan } from "@/modules/storage/service";

export const PUT = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user, profile } = await requireProvider();
  await updatePricingPlan(user, profile, (await params).id, await parseJson(req, pricingPlanSchema));
  return json({ ok: true });
});
