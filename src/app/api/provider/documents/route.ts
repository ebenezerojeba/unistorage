import { route, json } from "@/lib/http";
import { badRequest } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { MAX_DOCUMENT_BYTES, readValidatedFile } from "@/lib/uploads";
import { requireUser } from "@/modules/auth/session";
import { documentKindSchema } from "@/modules/provider/schemas";
import { addVerificationDocument } from "@/modules/provider/service";

export const POST = route(async (req) => {
  const user = await requireUser(["provider"]);
  await rateLimit(`upload:${user.id}`, 30, 600);
  const form = await req.formData().catch(() => {
    throw badRequest("Expected a multipart form upload");
  });
  const kind = documentKindSchema.parse(form.get("kind"));
  const file = await readValidatedFile(form.get("file"), { allowPdf: true, maxBytes: MAX_DOCUMENT_BYTES });
  const doc = await addVerificationDocument(user, kind, file);
  return json({ document: doc }, 201);
});
