import { route, json, parseJson } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { bankDetailsSchema } from "@/modules/provider/schemas";
import { setBankDetails } from "@/modules/provider/service";

export const PUT = route(async (req) => {
  const user = await requireUser(["provider"]);
  const saved = await setBankDetails(user, await parseJson(req, bankDetailsSchema));
  return json({ ok: true, accountName: saved.accountName, verified: saved.verified });
});
