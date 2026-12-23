import { json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { reviewSignal, reviewSignalSchema } from "@/modules/ai/insights";

/** Admin: mark a signal as reviewed, with a note. Audited; changes no other record. */
export const POST = route(async (req) => {
  const admin = await requireAdmin();
  await reviewSignal(admin, await parseJson(req, reviewSignalSchema));
  return json({ ok: true }, 201);
});
