import { json, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { generateBriefing } from "@/modules/ai/insights";
import { briefingMetrics } from "@/modules/ai/briefing-metrics";

/** Admin: generate an AI briefing from platform totals and rule-based signals. Advisory only. */
export const POST = route(async () => {
  const admin = await requireAdmin();
  const report = await generateBriefing(admin, await briefingMetrics());
  return json({ id: report._id }, 201);
});
