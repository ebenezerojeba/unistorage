import { route, json } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { getProviderForAdmin } from "@/modules/provider/service";

export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  await requireAdmin();
  return json({ provider: await getProviderForAdmin((await params).id) });
});
