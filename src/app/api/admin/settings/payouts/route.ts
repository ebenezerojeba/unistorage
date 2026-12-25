import { z } from "zod";
import { json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { setPayoutsRequireSecondAdmin } from "@/modules/admin/settings";

export const PATCH = route(async (req) => {
  const admin = await requireAdmin();
  const { requireSecondAdmin } = await parseJson(req, z.object({ requireSecondAdmin: z.boolean() }));
  return json(await setPayoutsRequireSecondAdmin(admin, requireSecondAdmin));
});
