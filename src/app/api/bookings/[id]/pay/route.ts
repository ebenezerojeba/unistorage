import { idParam, json, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { payForBooking } from "@/modules/booking/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const user = await requireUser(["customer"]);
  await rateLimit(`booking-pay:${user.id}`, 30, 3600);
  return json(await payForBooking(user, await idParam(params)));
});
