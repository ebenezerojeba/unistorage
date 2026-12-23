import { z } from "zod";
import { route, json, parseQuery } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { listProvidersForAdmin } from "@/modules/provider/service";
import { PROVIDER_STATUSES } from "@/modules/provider/constants";

const query = z.object({ status: z.enum(PROVIDER_STATUSES).optional(), q: z.string().max(100).optional(), page: z.coerce.number().int().min(1).default(1) });

export const GET = route(async (req) => {
  await requireAdmin();
  const { status, q, page } = parseQuery(req, query);
  return json(await listProvidersForAdmin({ status, q }, page));
});
