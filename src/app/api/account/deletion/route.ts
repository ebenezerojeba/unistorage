import { z } from "zod";
import { json, parseJson, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { cancelAccountDeletion, requestAccountDeletion } from "@/modules/user/service";

const schema = z.object({ password: z.string().min(1, "Enter your password").max(128), reason: z.string().trim().max(500).optional() });

export const POST = route(async (req) => {
  const user = await requireUser();
  await rateLimit(`deletion:${user.id}`, 5, 900);
  const { password, reason } = await parseJson(req, schema);
  return json(await requestAccountDeletion(user, password, reason));
});

export const DELETE = route(async () => {
  const user = await requireUser();
  await cancelAccountDeletion(user);
  return json({ ok: true });
});
