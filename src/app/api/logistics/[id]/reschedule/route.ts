import { idParam, json, parseJson, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { reschedulePickupSchema } from "@/modules/logistics/schemas";
import { reschedulePickup } from "@/modules/logistics/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser(["customer"]);
  const id = await idParam(params);
  await reschedulePickup(user, id, await parseJson(req, reschedulePickupSchema));
  return json({ ok: true });
});
