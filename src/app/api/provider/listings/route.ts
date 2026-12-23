import { route, json, parseJson } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { listingSchema } from "@/modules/storage/schemas";
import { createListing, listOwnListings } from "@/modules/storage/service";

export const GET = route(async () => {
  const { profile } = await requireProvider();
  return json({ listings: await listOwnListings(profile._id) });
});

export const POST = route(async (req) => {
  const { user, profile } = await requireProvider();
  const listing = await createListing(user, profile, await parseJson(req, listingSchema));
  return json({ listing: { id: listing.id } }, 201);
});
