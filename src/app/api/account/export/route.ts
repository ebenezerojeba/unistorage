import { route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { exportAccountData } from "@/modules/user/service";

/** NDPA data access request: a JSON download of the user's personal data. */
export const GET = route(async () => {
  const user = await requireUser();
  await rateLimit(`data-export:${user.id}`, 5, 3600);
  const data = await exportAccountData(user);
  const date = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="storespace-data-${date}.json"`,
      "Cache-Control": "no-store",
    },
  });
});
