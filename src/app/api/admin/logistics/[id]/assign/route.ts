import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { assignLogisticsSchema } from "@/modules/logistics/schemas";
import { assignLogistics } from "@/modules/logistics/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const id = await idParam(params);
  const result = await assignLogistics(admin, id, await parseJson(req, assignLogisticsSchema));
  return json({ ok: true, ...(result ?? {}) });
});
