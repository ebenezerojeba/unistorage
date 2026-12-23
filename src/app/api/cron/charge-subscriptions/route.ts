import { json, route } from "@/lib/http";
import { requireCron } from "@/lib/cron";
import { chargeDueSubscriptions } from "@/modules/subscription/service";

export const maxDuration = 60;

export const GET = route(async (req) => {
  requireCron(req);
  return json(await chargeDueSubscriptions());
});
