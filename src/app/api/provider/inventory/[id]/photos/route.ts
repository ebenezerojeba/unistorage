import { badRequest } from "@/lib/errors";
import { idParam, json, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { MAX_IMAGE_BYTES, readValidatedFile } from "@/lib/uploads";
import { requireProvider } from "@/modules/auth/session";
import { addInventoryPhoto } from "@/modules/inventory/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const ctx = await requireProvider({ allowSuspended: true });
  const id = await idParam(params);
  await rateLimit(`upload:${ctx.user.id}`, 30, 600);
  const form = await req.formData().catch(() => {
    throw badRequest("Expected a multipart form upload");
  });
  const file = await readValidatedFile(form.get("file"), { allowPdf: false, maxBytes: MAX_IMAGE_BYTES });
  return json(await addInventoryPhoto(ctx, id, file), 201);
});
