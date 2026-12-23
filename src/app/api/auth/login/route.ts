import { route, json, parseJson, clientIp } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { loginSchema } from "@/modules/auth/schemas";
import { authenticate } from "@/modules/auth/service";
import { createSession, dashboardPath } from "@/modules/auth/session";

export const POST = route(async (req) => {
  await rateLimit(`login:${clientIp(req)}`, 20, 900);
  const input = await parseJson(req, loginSchema);
  await rateLimit(`login-email:${input.email}`, 10, 900);
  const user = await authenticate(input);
  await createSession(user);
  return json({ user: { id: user.id, name: user.name, role: user.role }, redirectTo: dashboardPath(user.role) });
});
