import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { reasonSchema } from "@/modules/admin/schemas";
import { rejectDeletionRequest } from "@/modules/user/admin";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { reason } = await parseJson(req, reasonSchema);
  await rejectDeletionRequest(admin, await idParam(params), reason);
  return json({ ok: true });
});
