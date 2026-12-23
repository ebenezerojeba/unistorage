import { json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { settingsSchema } from "@/modules/admin/schemas";
import { updateSettings } from "@/modules/admin/settings";

export const PATCH = route(async (req) => {
  const admin = await requireAdmin();
  return json(await updateSettings(admin, await parseJson(req, settingsSchema)));
});
