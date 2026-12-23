import { route, json } from "@/lib/http";
import { getCurrentUser } from "@/modules/auth/session";

export const GET = route(async () => {
  return json({ user: await getCurrentUser() });
});
