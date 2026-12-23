import { json, parseJson, route } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { chatSchema } from "@/modules/ai/assistant";
import { runProviderAssistant } from "@/modules/ai/provider-assistant";

/** Provider assistant: the provider id comes from the session, never from the request. */
export const POST = route(async (req) => {
  const { user, profile } = await requireProvider({ allowSuspended: true });
  const input = await parseJson(req, chatSchema);
  return json(await runProviderAssistant(user, profile._id, input));
});
