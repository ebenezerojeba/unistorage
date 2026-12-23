import { idParam, json, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { processAccountDeletion } from "@/modules/user/admin";

/** Carry out a pending erasure request (anonymise the account). */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const admin = await requireAdmin();
  return json({ ok: true, ...(await processAccountDeletion(admin, await idParam(params))) });
});
