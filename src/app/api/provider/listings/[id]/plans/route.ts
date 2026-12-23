import { route, json, parseJson } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { pricingPlanSchema } from "@/modules/storage/schemas";
import { createPricingPlan } from "@/modules/storage/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user, profile } = await requireProvider();
  const plan = await createPricingPlan(user, profile, (await params).id, await parseJson(req, pricingPlanSchema));
  return json({ plan: { id: plan.id } }, 201);
});
