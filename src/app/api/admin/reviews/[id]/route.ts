import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { reviewModerationSchema } from "@/modules/review/schemas";
import { setReviewStatus } from "@/modules/review/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { status, reason } = await parseJson(req, reviewModerationSchema);
  const r = await setReviewStatus(admin, await idParam(params), status, reason);
  return json({ ok: true, status: r.status });
});
