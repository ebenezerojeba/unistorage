import { idParam, json, parseJson, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { createCollectionSchema } from "@/modules/collection/schemas";
import { createCollectionRequest } from "@/modules/collection/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser(["customer"]);
  const id = await idParam(params);
  const input = await parseJson(req, createCollectionSchema);
  const created = await createCollectionRequest(user, id, input);
  return json({ id: created._id, reference: created.reference }, 201);
});
