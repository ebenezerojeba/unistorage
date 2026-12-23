import { json, parseJson, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { chatSchema, runStorageAssistant } from "@/modules/ai/assistant";

/** Storage assistant for signed-in users. Read-only: it can search and quote, never book or pay. */
export const POST = route(async (req) => {
  const user = await requireUser();
  const input = await parseJson(req, chatSchema);
  return json(await runStorageAssistant(user, input));
});
