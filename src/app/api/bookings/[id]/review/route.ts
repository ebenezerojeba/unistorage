import { idParam, json, parseJson, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { reviewSchema } from "@/modules/review/schemas";
import { submitReview } from "@/modules/review/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireUser(["customer"]);
  return json(await submitReview(user, await idParam(params), await parseJson(req, reviewSchema)), 201);
});
