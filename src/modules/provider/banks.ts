import "server-only";
import { optionalEnv } from "@/lib/env";
import { listBanks } from "@/lib/paystack";

type Bank = { name: string; code: string };

// Paystack's bank list changes rarely; keep it for 12 hours per server instance.
const TTL_MS = 12 * 60 * 60 * 1000;
let cache: { at: number; banks: Bank[] } | null = null;

/** Banks providers can choose for payouts, or null when Paystack isn't configured (manual entry). */
export async function payoutBanks(): Promise<Bank[] | null> {
  if (!optionalEnv("PAYSTACK_SECRET_KEY")) return null;
  if (cache && Date.now() - cache.at < TTL_MS) return cache.banks;
  const banks = await listBanks();
  cache = { at: Date.now(), banks };
  return banks;
}

export async function bankByCode(code: string): Promise<Bank | null> {
  const banks = await payoutBanks();
  if (!banks) throw new Error("Paystack isn't configured, so banks can't be looked up");
  return banks.find((b) => b.code === code) ?? null;
}

/** For tests. */
export function clearBankCache() {
  cache = null;
}
