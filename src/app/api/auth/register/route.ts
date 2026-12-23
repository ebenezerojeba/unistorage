import { route, json, parseJson, clientIp } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { registerSchema } from "@/modules/auth/schemas";
import { registerUser } from "@/modules/auth/service";
import { createSession, dashboardPath } from "@/modules/auth/session";

export const POST = route(async (req) => {
  await rateLimit(`register:${clientIp(req)}`, 10, 3600);
  const input = await parseJson(req, registerSchema);
  const user = await registerUser(input);
  await createSession(user);
  return json({ user: { id: user.id, name: user.name, role: user.role }, redirectTo: user.role === "provider" ? "/provider/onboarding" : dashboardPath(user.role) }, 201);
});
