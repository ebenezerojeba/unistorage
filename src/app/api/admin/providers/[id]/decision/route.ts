import { z } from "zod";
import { route, json, parseJson } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { reviewProvider } from "@/modules/provider/service";

const body = z.object({ decision: z.enum(["approve", "reject", "suspend", "reinstate"]), reason: z.string().trim().max(1000).default("") });

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { decision, reason } = await parseJson(req, body);
  const p = await reviewProvider(admin, (await params).id, decision, reason);
  return json({ status: p.status });
});
