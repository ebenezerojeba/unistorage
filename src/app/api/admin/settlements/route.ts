import { json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { createSettlementSchema } from "@/modules/settlement/schemas";
import { createSettlement } from "@/modules/settlement/service";

export const POST = route(async (req) => {
  const admin = await requireAdmin();
  return json(await createSettlement(admin, await parseJson(req, createSettlementSchema)), 201);
});
