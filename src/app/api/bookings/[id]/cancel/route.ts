import { idParam, json, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { cancelUnpaidBooking } from "@/modules/booking/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const user = await requireUser(["customer"]);
  await cancelUnpaidBooking(user, await idParam(params));
  return json({ ok: true });
});
