import { json, parseJson, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { changePasswordSchema } from "@/modules/auth/schemas";
import { changePassword } from "@/modules/user/service";

export const POST = route(async (req) => {
  const user = await requireUser();
  await rateLimit(`password-change:${user.id}`, 5, 900);
  await changePassword(user, await parseJson(req, changePasswordSchema));
  return json({ ok: true });
});
