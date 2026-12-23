import { idParam, json, parseJson, route } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { inventoryStatusSchema } from "@/modules/inventory/schemas";
import { changeInventoryStatus } from "@/modules/inventory/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const ctx = await requireProvider({ allowSuspended: true });
  const id = await idParam(params);
  const input = await parseJson(req, inventoryStatusSchema);
  const rec = await changeInventoryStatus(ctx, id, input);
  return json({ id: rec._id, status: rec.status });
});
