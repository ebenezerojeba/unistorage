import { idParam, json, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { approveSettlement } from "@/modules/settlement/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const admin = await requireAdmin();
  const st = await approveSettlement(admin, await idParam(params));
  return json({ ok: true, status: st.status });
});
