import { idParam, json, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { payNextCycle } from "@/modules/subscription/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const user = await requireUser(["customer"]);
  await rateLimit(`sub-pay:${user.id}`, 20, 3600);
  return json(await payNextCycle(user, await idParam(params)));
});
