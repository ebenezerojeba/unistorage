import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { markPaidSchema } from "@/modules/settlement/schemas";
import { markSettlementPaid } from "@/modules/settlement/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const st = await markSettlementPaid(admin, await idParam(params), await parseJson(req, markPaidSchema));
  return json({ ok: true, status: st.status });
});
