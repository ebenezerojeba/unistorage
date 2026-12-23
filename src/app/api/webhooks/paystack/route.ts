import { errorResponse, json } from "@/lib/http";
import { handlePaystackWebhook } from "@/modules/payment/service";

/**
 * Paystack webhook. The raw body's HMAC-SHA512 signature is checked before
 * anything is parsed; events are de-duplicated and processing is idempotent.
 * A non-2xx response makes Paystack retry.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  try {
    const result = await handlePaystackWebhook(raw, req.headers.get("x-paystack-signature"));
    return json({ ok: true, duplicate: "duplicate" in result });
  } catch (err) {
    return errorResponse(err);
  }
}
