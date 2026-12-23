import { badRequest } from "@/lib/errors";
import { idParam, json, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { recognizeItems } from "@/modules/ai/recognition";

/**
 * Customer: describe belongings from photos as a draft list. Nothing is
 * saved and the photos are not kept; the customer confirms the list before
 * it is recorded (see ./bulk).
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser(["customer"]);
  const id = await idParam(params);
  const form = await req.formData().catch(() => {
    throw badRequest("Expected a multipart form upload");
  });
  return json(await recognizeItems(user, id, form.getAll("photos")));
});
