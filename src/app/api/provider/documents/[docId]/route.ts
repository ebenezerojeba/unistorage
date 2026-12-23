import { route, json } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { removeVerificationDocument } from "@/modules/provider/service";

export const DELETE = route<{ params: Promise<{ docId: string }> }>(async (_req, { params }) => {
  const user = await requireUser(["provider"]);
  await removeVerificationDocument(user, (await params).docId);
  return json({ ok: true });
});
