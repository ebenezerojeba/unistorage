import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { cancelLogisticsSchema } from "@/modules/logistics/schemas";
import { cancelLogistics } from "@/modules/logistics/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const id = await idParam(params);
  const result = await cancelLogistics(admin, id, await parseJson(req, cancelLogisticsSchema));
  return json({ ok: true, ...(result ?? {}) });
});
