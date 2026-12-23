import { json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { partnerSchema } from "@/modules/logistics/schemas";
import { createPartner, listPartners } from "@/modules/logistics/service";

export const GET = route(async () => {
  await requireAdmin();
  return json({ partners: await listPartners() });
});

export const POST = route(async (req) => {
  const admin = await requireAdmin();
  const p = await createPartner(admin, await parseJson(req, partnerSchema));
  return json({ id: p._id }, 201);
});
