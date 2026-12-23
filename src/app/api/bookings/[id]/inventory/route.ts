import { idParam, json, parseJson, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { declareItemSchema } from "@/modules/inventory/schemas";
import { declareExpectedItem } from "@/modules/inventory/service";

/** Customer lists an item they're bringing. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser(["customer"]);
  const id = await idParam(params);
  await rateLimit(`inventory-declare:${user.id}`, 60, 3600);
  const input = await parseJson(req, declareItemSchema);
  const rec = await declareExpectedItem(user, id, input);
  return json({ id: rec._id, inventoryRef: rec.inventoryRef }, 201);
});
