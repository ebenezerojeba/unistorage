import { route, json, parseJson } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { locationSchema } from "@/modules/storage/schemas";
import { createLocation, listLocations } from "@/modules/storage/service";

export const GET = route(async () => {
  const { profile } = await requireProvider();
  return json({ locations: await listLocations(profile._id) });
});

export const POST = route(async (req) => {
  const { user, profile } = await requireProvider();
  const loc = await createLocation(user, profile, await parseJson(req, locationSchema));
  return json({ location: { id: loc.id } }, 201);
});
