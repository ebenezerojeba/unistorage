import { idParam, json, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { removeExpectedItem } from "@/modules/inventory/service";

/** Customer removes an item they listed but haven't handed over. */
export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const user = await requireUser(["customer"]);
  await removeExpectedItem(user, await idParam(params));
  return json({ ok: true });
});
