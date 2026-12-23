import { route, json } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { submitForVerification } from "@/modules/provider/service";

export const POST = route(async () => {
  const user = await requireUser(["provider"]);
  const profile = await submitForVerification(user);
  return json({ status: profile.status });
});
