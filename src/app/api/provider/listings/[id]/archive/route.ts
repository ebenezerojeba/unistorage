import { route, json } from "@/lib/http";
import { requireProvider } from "@/modules/auth/session";
import { archiveListing } from "@/modules/storage/service";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user, profile } = await requireProvider();
  await archiveListing(user, profile, (await params).id);
  return json({ ok: true });
});
