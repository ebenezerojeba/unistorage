import { idParam, json, parseJson, route } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { inventoryDetailsSchema } from "@/modules/inventory/schemas";
import { updateInventoryDetails } from "@/modules/inventory/service";

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const ctx = await requireProvider({ allowSuspended: true });
  const id = await idParam(params);
  const input = await parseJson(req, inventoryDetailsSchema);
  const rec = await updateInventoryDetails(ctx, id, input);
  return json({ id: rec._id });
});
