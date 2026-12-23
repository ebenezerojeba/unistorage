import { clientIp, json, parseJson, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { quoteSchema } from "@/modules/booking/schemas";
import { publicQuote } from "@/modules/booking/quote";

/** Server-computed price and availability. Public; prices are never taken from the client. */
export const POST = route(async (req) => {
  await rateLimit(`quote:${clientIp(req)}`, 120, 600);
  const input = await parseJson(req, quoteSchema);
  return json({ quote: await publicQuote(input) });
});
