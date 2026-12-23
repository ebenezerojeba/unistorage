import { idParam, json, route } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { draftListingDescription } from "@/modules/ai/provider-assistant";

/** Draft a description for the provider to edit. Saves nothing. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user, profile } = await requireProvider();
  const id = await idParam(params);
  return json(await draftListingDescription(user, profile._id, id));
});
