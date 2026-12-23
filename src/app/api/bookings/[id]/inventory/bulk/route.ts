import { idParam, json, parseJson, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { declareItemsSchema } from "@/modules/inventory/schemas";
import { declareExpectedItems } from "@/modules/inventory/service";

/** Customer lists several items at once. AI-drafted lists must be confirmed by the customer. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser(["customer"]);
  const id = await idParam(params);
  await rateLimit(`inventory-declare:${user.id}`, 60, 3600);
  const input = await parseJson(req, declareItemsSchema);
  const recs = await declareExpectedItems(user, id, input.items, { aiAssisted: input.aiAssisted });
  return json({ created: recs.map((r) => ({ id: r._id, inventoryRef: r.inventoryRef })) }, 201);
});
