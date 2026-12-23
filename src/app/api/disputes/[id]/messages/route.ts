import { idParam, json, parseJson, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { ProviderProfile } from "@/modules/provider/model";
import { disputeMessageSchema } from "@/modules/dispute/schemas";
import { addDisputeMessage } from "@/modules/dispute/service";

/** Either party or an admin replies on a problem report. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser();
  const id = await idParam(params);
  const { body } = await parseJson(req, disputeMessageSchema);
  const providerId = user.role === "provider" ? (await ProviderProfile.findOne({ user: user.id }).select("_id").lean())?._id.toString() : undefined;
  await addDisputeMessage({ user, providerId }, id, body);
  return json({ ok: true }, 201);
});
