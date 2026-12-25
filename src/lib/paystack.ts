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

// ---------------------------------------------------------------- Transfers (provider payouts)

/** Payouts through Paystack Transfers are on only when PAYSTACK_TRANSFERS_ENABLED=true and a secret key is set. */
export function transfersEnabled() {
  return optionalEnv("PAYSTACK_TRANSFERS_ENABLED")?.toLowerCase() === "true" && !!optionalEnv("PAYSTACK_SECRET_KEY");
}

export type PaystackBank = { name: string; code: string; slug?: string; active?: boolean; type?: string; currency?: string; supports_transfer?: boolean; is_deleted?: boolean | null };

/** Nigerian banks that can receive transfers (NUBAN, NGN, active). */
export async function listBanks(): Promise<{ name: string; code: string }[]> {
  const banks = await call<PaystackBank[]>("GET", "/bank?country=nigeria&currency=NGN&type=nuban&perPage=200");
  return banks
    .filter((b) => b.active !== false && !b.is_deleted && b.supports_transfer !== false && b.code)
    .map((b) => ({ name: b.name, code: String(b.code) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The account holder's name as the bank has it. Null when the account doesn't exist at that bank. */
export async function resolveAccount(accountNumber: string, bankCode: string): Promise<{ accountName: string; accountNumber: string } | null> {
  try {
    const d = await call<{ account_number: string; account_name: string }>("GET", `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`);
    return { accountName: d.account_name, accountNumber: d.account_number };
  } catch (err) {
    if (err instanceof PaystackError && err.httpStatus !== undefined && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 401) return null;
    throw err;
  }
}

/** Register a bank account to pay. Paystack returns the existing recipient for an account it already knows. */
export async function createTransferRecipient(input: { name: string; accountNumber: string; bankCode: string; metadata?: Record<string, unknown> }) {
  const d = await call<{ recipient_code: string }>("POST", "/transferrecipient", {
    type: "nuban",
    name: input.name,
    account_number: input.accountNumber,
    bank_code: input.bankCode,
    currency: "NGN",
    metadata: input.metadata,
  });
  return { recipientCode: d.recipient_code };
}

export type PaystackTransfer = {
  reference: string;
  transfer_code?: string;
  /** pending | received | otp | success | failed | reversed | abandoned | blocked | rejected */
  status: string;
  amount: number;
  currency?: string;
  reason?: string | null;
  gateway_response?: string | null;
  transferred_at?: string | null;
  recipient?: { recipient_code?: string } | string | null;
};

/** Send money from the Paystack balance. `reference` makes the request idempotent. */
export async function initiateTransfer(input: { amountKobo: Kobo; recipientCode: string; reference: string; reason: string }) {
  return call<PaystackTransfer>("POST", "/transfer", {
    source: "balance",
    amount: input.amountKobo,
    recipient: input.recipientCode,
    reference: input.reference,
    reason: input.reason,
    currency: "NGN",
  });
}

/** Complete a transfer that is waiting for the OTP Paystack sent to the business owner. */
export async function finalizeTransfer(transferCode: string, otp: string) {
  return call<PaystackTransfer>("POST", "/transfer/finalize_transfer", { transfer_code: transferCode, otp });
}

export async function resendTransferOtp(transferCode: string) {
  await call<unknown>("POST", "/transfer/resend_otp", { transfer_code: transferCode, reason: "resend_otp" });
}

/** The transfer as Paystack has it, or null when Paystack has none with this reference. */
export async function verifyTransfer(reference: string): Promise<PaystackTransfer | null> {
  try {
    return await call<PaystackTransfer>("GET", `/transfer/verify/${encodeURIComponent(reference)}`);
  } catch (err) {
    if (err instanceof PaystackError && err.httpStatus === 404) return null;
    throw err;
  }
}
