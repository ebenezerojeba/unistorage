import { json, parseJson, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { updateProfileSchema } from "@/modules/auth/schemas";
import { getAccount, updateAccountProfile } from "@/modules/user/service";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ account: await getAccount(user.id) });
});

export const PUT = route(async (req) => {
  const user = await requireUser();
  const input = await parseJson(req, updateProfileSchema);
  return json({ account: await updateAccountProfile(user, input) });
});
