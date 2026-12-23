import "server-only";
import { AppError } from "./errors";
import { env, optionalEnv } from "./env";
import { hmacSha512, safeEqualHex } from "./crypto";
import type { Kobo } from "./money";

/**
 * Minimal Paystack REST client. All calls are server-side with the secret
 * key; amounts are integer kobo. Nothing here decides that a booking is
 * paid: callers pass verified transaction data to the payment service.
 */

export type PaystackAuthorization = {
  authorization_code?: string;
  reusable?: boolean;
  last4?: string;
  exp_month?: string;
  exp_year?: string;
  brand?: string;
  card_type?: string;
  channel?: string;
};

export type PaystackTransaction = {
  id: number | string;
  reference: string;
  status: string; // success | failed | abandoned | ongoing | pending | reversed ...
  amount: number;
  currency: string;
  paid_at?: string | null;
  channel?: string | null;
  gateway_response?: string | null;
  authorization?: PaystackAuthorization | null;
  customer?: { email?: string } | null;
};

export type PaystackRefund = {
  id?: number | string;
  status?: string; // pending | processing | processed | failed
  amount?: number;
  transaction?: { reference?: string } | number | string;
};

function baseUrl() {
  // Overridable for staging proxies and local contract tests; defaults to Paystack.
  return (optionalEnv("PAYSTACK_BASE_URL") ?? "https://api.paystack.co").replace(/\/$/, "");
}

export class PaystackError extends AppError {
  constructor(
    message: string,
    readonly httpStatus?: number,
  ) {
    super("PAYMENT_ERROR", message);
  }
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const secret = env.paystackSecretKey; // throws ConfigError (-> 503) when unset
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}${path}`, {
      method,
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch (err) {
    console.error("[paystack] network error", path, err instanceof Error ? err.message : err);
    throw new PaystackError("We couldn't reach the payment provider. Please try again.");
  }
  const json = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
  if (!res.ok || !json?.status) {
    console.error("[paystack] request failed", path, res.status, json?.message);
    throw new PaystackError(json?.message ? `Payment provider: ${json.message}` : "The payment provider rejected the request.", res.status);
  }
  return json.data as T;
}

export async function initializeTransaction(input: {
  email: string;
  amountKobo: Kobo;
  reference: string;
  callbackUrl: string;
  channels?: string[];
  metadata?: Record<string, unknown>;
}) {
  return call<{ authorization_url: string; access_code: string; reference: string }>("POST", "/transaction/initialize", {
    email: input.email,
    amount: input.amountKobo,
    currency: "NGN",
    reference: input.reference,
    callback_url: input.callbackUrl,
    channels: input.channels,
    metadata: input.metadata,
  });
}

/** Returns null when Paystack has no transaction with this reference. */
export async function verifyTransaction(reference: string): Promise<PaystackTransaction | null> {
  try {
    return await call<PaystackTransaction>("GET", `/transaction/verify/${encodeURIComponent(reference)}`);
  } catch (err) {
    if (err instanceof PaystackError && err.httpStatus === 404) return null;
    throw err;
  }
}

export async function chargeAuthorization(input: { authorizationCode: string; email: string; amountKobo: Kobo; reference: string; metadata?: Record<string, unknown> }) {
  return call<PaystackTransaction>("POST", "/transaction/charge_authorization", {
    authorization_code: input.authorizationCode,
    email: input.email,
    amount: input.amountKobo,
    currency: "NGN",
    reference: input.reference,
    metadata: input.metadata,
  });
}

export async function createRefund(input: { reference: string; amountKobo: Kobo; note?: string }) {
  return call<PaystackRefund>("POST", "/refund", { transaction: input.reference, amount: input.amountKobo, merchant_note: input.note });
}

/** Paystack signs the raw request body with HMAC-SHA512 using the secret key. */
export function verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = hmacSha512(env.paystackWebhookSecret, rawBody);
  return safeEqualHex(expected, signature.trim().toLowerCase());
}
