import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { partnerSchema } from "@/modules/logistics/schemas";
import { updatePartner } from "@/modules/logistics/service";

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const id = await idParam(params);
  const p = await updatePartner(admin, id, await parseJson(req, partnerSchema));
  return json({ id: p._id });
});
