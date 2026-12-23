import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { reasonSchema } from "@/modules/admin/schemas";
import { cancelBookingByAdmin } from "@/modules/booking/admin";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { reason } = await parseJson(req, reasonSchema);
  return json({ ok: true, ...(await cancelBookingByAdmin(admin, await idParam(params), reason)) });
});
