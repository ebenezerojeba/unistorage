import { route, json, parseJson } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { providerProfileSchema } from "@/modules/provider/schemas";
import { getProviderProfileForUser, upsertProviderProfile, verificationChecklist } from "@/modules/provider/service";

export const GET = route(async () => {
  const user = await requireUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  return json({ profile, checklist: profile ? verificationChecklist(profile) : null });
});

export const PUT = route(async (req) => {
  const user = await requireUser(["provider"]);
  const input = await parseJson(req, providerProfileSchema);
  const profile = await upsertProviderProfile(user, input);
  return json({ profile: { id: profile.id, status: profile.status } });
});
