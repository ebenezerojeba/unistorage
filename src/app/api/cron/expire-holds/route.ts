import { json, route } from "@/lib/http";
import { requireCron } from "@/lib/cron";
import { expireStaleBookings } from "@/modules/booking/service";

export const maxDuration = 60;

export const GET = route(async (req) => {
  requireCron(req);
  return json(await expireStaleBookings());
});
