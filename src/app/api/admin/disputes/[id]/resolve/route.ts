import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { resolveDisputeSchema } from "@/modules/dispute/schemas";
import { resolveDispute } from "@/modules/dispute/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { reason } = await parseJson(req, resolveDisputeSchema);
  await resolveDispute(admin, await idParam(params), reason);
  return json({ ok: true });
});
