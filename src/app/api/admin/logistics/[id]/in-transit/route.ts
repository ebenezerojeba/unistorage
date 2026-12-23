import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { logisticsNoteSchema } from "@/modules/logistics/schemas";
import { markInTransit } from "@/modules/logistics/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const id = await idParam(params);
  const result = await markInTransit(admin, id, await parseJson(req, logisticsNoteSchema));
  return json({ ok: true, ...(result ?? {}) });
});
