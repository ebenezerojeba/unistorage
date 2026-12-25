import { json, route } from "@/lib/http";
import { requireCron } from "@/lib/cron";
import { syncOpenPayouts } from "@/modules/settlement/payout";

export const maxDuration = 60;

/** Daily backstop for missed transfer webhooks: checks open and recent payouts with Paystack. */
export const GET = route(async (req) => {
  requireCron(req);
  return json(await syncOpenPayouts());
});
