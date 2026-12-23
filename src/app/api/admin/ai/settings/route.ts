import { z } from "zod";
import { json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { setAiEnabled } from "@/modules/admin/settings";

/** Admin: switch every AI feature on or off. The rest of the app is unaffected. */
export const PATCH = route(async (req) => {
  const admin = await requireAdmin();
  const { enabled } = await parseJson(req, z.object({ enabled: z.boolean() }));
  await setAiEnabled(admin, enabled);
  return json({ enabled });
});
