import { idParam, json, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { investigateDispute } from "@/modules/dispute/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const admin = await requireAdmin();
  await investigateDispute(admin, await idParam(params));
  return json({ ok: true });
});
