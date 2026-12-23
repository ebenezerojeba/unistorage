import { route, json, parseJson } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { locationSchema } from "@/modules/storage/schemas";
import { getOwnLocation, updateLocation } from "@/modules/storage/service";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const { profile } = await requireProvider();
  return json({ location: await getOwnLocation(profile._id, (await params).id) });
});

export const PUT = route<Ctx>(async (req, { params }) => {
  const { user, profile } = await requireProvider();
  await updateLocation(user, profile, (await params).id, await parseJson(req, locationSchema));
  return json({ ok: true });
});
