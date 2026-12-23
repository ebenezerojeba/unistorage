import { idParam, json, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { reactivateUser } from "@/modules/user/admin";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const admin = await requireAdmin();
  return json({ ok: true, ...(await reactivateUser(admin, await idParam(params))) });
});
