import { route, json } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { submitListingForReview } from "@/modules/storage/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user, profile } = await requireProvider();
  const listing = await submitListingForReview(user, profile, (await params).id);
  return json({ status: listing.status });
});
