import { z } from "zod";
import { route, json, parseQuery } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { listListingsForAdmin } from "@/modules/storage/service";
import { LISTING_STATUSES } from "@/modules/storage/constants";

const query = z.object({ status: z.enum(LISTING_STATUSES).optional(), page: z.coerce.number().int().min(1).default(1) });

export const GET = route(async (req) => {
  await requireAdmin();
  const { status, page } = parseQuery(req, query);
  return json(await listListingsForAdmin({ status }, page));
});
