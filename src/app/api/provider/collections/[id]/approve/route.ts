import { idParam, json, parseJson, route } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { approveCollectionSchema } from "@/modules/collection/schemas";
import { approveCollection } from "@/modules/collection/service";

// Suspended providers can still hand belongings back.
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const ctx = await requireProvider({ allowSuspended: true });
  const id = await idParam(params);
  const input = await parseJson(req, approveCollectionSchema);
  await approveCollection(ctx, id, input);
  return json({ ok: true });
});
