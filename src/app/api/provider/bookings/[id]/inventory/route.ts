import { idParam, json, parseJson, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { requireProvider } from "@/modules/auth/session";
import { checkInSchema } from "@/modules/inventory/schemas";
import { checkInItem } from "@/modules/inventory/service";

/** Provider checks in an item that arrived (new, or one the customer listed). */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const ctx = await requireProvider({ approved: true });
  const id = await idParam(params);
  await rateLimit(`inventory-checkin:${ctx.user.id}`, 200, 3600);
  const input = await parseJson(req, checkInSchema);
  const rec = await checkInItem(ctx, id, input);
  return json({ id: rec._id, inventoryRef: rec.inventoryRef, status: rec.status }, 201);
});
