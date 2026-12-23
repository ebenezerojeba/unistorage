import { idParam, json, parseJson, route } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { releaseCollectionSchema } from "@/modules/collection/schemas";
import { releaseCollection } from "@/modules/collection/service";

// Suspended providers can still hand belongings back.
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const ctx = await requireProvider({ allowSuspended: true });
  const id = await idParam(params);
  const input = await parseJson(req, releaseCollectionSchema);
  return json(await releaseCollection(ctx, id, input));
});
