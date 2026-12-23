import { idParam, json, route } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { confirmPickupReceived } from "@/modules/logistics/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const ctx = await requireProvider({ allowSuspended: true });
  await confirmPickupReceived(ctx, await idParam(params));
  return json({ ok: true });
});
