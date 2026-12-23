import { z } from "zod";
import { json, parseJson, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { revokeSessions } from "@/modules/user/service";

const schema = z.object({ includeCurrent: z.boolean().default(false) });

/** Sign out of other devices (or everywhere, including this one). */
export const DELETE = route(async (req) => {
  const user = await requireUser();
  const { includeCurrent } = await parseJson(req, schema);
  await revokeSessions(user, { includeCurrent });
  return json({ ok: true });
});
