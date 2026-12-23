import { route, json, parseJson } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { listingSchema } from "@/modules/storage/schemas";
import { getOwnListing, updateListing } from "@/modules/storage/service";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const { profile } = await requireProvider();
  return json(await getOwnListing(profile._id, (await params).id));
});

export const PUT = route<Ctx>(async (req, { params }) => {
  const { user, profile } = await requireProvider();
  const listing = await updateListing(user, profile, (await params).id, await parseJson(req, listingSchema));
  return json({ status: listing.status });
});
