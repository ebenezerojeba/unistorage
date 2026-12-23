import { idParam, json, parseJson, route } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { openDisputeSchema } from "@/modules/dispute/schemas";
import { openDispute } from "@/modules/dispute/service";

/** Provider reports a problem with a booking. Suspended providers can still report. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user, profile } = await requireProvider({ allowSuspended: true });
  return json(await openDispute({ user, providerId: profile._id.toString() }, await idParam(params), await parseJson(req, openDisputeSchema)), 201);
});
