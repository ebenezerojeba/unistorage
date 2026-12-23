import { json, parseJson, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { createBookingSchema } from "@/modules/booking/schemas";
import { createBooking } from "@/modules/booking/service";

/** Create a booking with a capacity hold and start the Paystack checkout. Customers only. */
export const POST = route(async (req) => {
  const user = await requireUser(["customer"]);
  await rateLimit(`booking:${user.id}`, 20, 3600);
  const input = await parseJson(req, createBookingSchema);
  const r = await createBooking(user, input);
  return json(
    { bookingId: r.bookingId, reference: r.reference, holdExpiresAt: r.holdExpiresAt, authorizationUrl: r.authorizationUrl, paymentError: r.paymentError },
    201,
  );
});
