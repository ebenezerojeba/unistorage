import { json, route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { payoutBanks } from "@/modules/provider/banks";

/** Banks a provider can be paid to. `banks: null` means Paystack isn't configured: type the bank instead. */
export const GET = route(async () => {
  await requireUser(["provider", "admin"]);
  return json({ banks: await payoutBanks() });
});
