import { z } from "zod";
import { json, parseJson, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { markRead } from "@/modules/notification/service";

const schema = z.object({ ids: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(100).optional() });

/** Mark the caller's own notifications as read (all, or the given ids). */
export const POST = route(async (req) => {
  const user = await requireUser();
  const { ids } = await parseJson(req, schema);
  await markRead(user.id, ids);
  return json({ ok: true });
});
