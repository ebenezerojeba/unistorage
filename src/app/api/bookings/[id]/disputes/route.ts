import { idParam, json, parseJson, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { openDisputeSchema } from "@/modules/dispute/schemas";
import { openDispute } from "@/modules/dispute/service";

/** Customer reports a problem with their booking. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser(["customer"]);
  return json(await openDispute({ user }, await idParam(params), await parseJson(req, openDisputeSchema)), 201);
});
