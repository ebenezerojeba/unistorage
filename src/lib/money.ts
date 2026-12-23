/**
 * All money is integer kobo (1 NGN = 100 kobo). Never use floats for amounts.
 */
export type Kobo = number;

export function assertKobo(value: number, label = "amount"): asserts value is Kobo {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer number of kobo`);
  }
}

/** Parse a user-entered naira string like "10,000.50" into kobo, without floats. */
export function nairaToKobo(input: string | number): Kobo {
  const s = String(input).replace(/[₦,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error(`Invalid naira amount: ${input}`);
  const [whole, frac = ""] = s.split(".");
  const kobo = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  assertKobo(kobo);
  return kobo;
}

/** Render kobo as a string of naira with 2 decimals, for form defaults. */
export function koboToNairaString(kobo: Kobo): string {
  const whole = Math.trunc(kobo / 100);
  const frac = String(kobo % 100).padStart(2, "0");
  return frac === "00" ? String(whole) : `${whole}.${frac}`;
}

export function formatNaira(kobo: Kobo, opts: { showKobo?: boolean } = {}): string {
  const whole = Math.trunc(kobo / 100);
  const frac = kobo % 100;
  const wholeStr = whole.toLocaleString("en-NG");
  if (opts.showKobo || frac !== 0) return `₦${wholeStr}.${String(frac).padStart(2, "0")}`;
  return `₦${wholeStr}`;
}

/**
 * Apply a rate expressed in basis points (1500 = 15%) using integer maths,
 * rounding half up. 10_000 kobo at 1500 bps => 1_500 kobo.
 */
export function applyBps(amount: Kobo, bps: number): Kobo {
  assertKobo(amount);
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new Error("bps must be an integer 0..10000");
  return Math.floor((amount * bps + 5_000) / 10_000);
}

export function splitCommission(amount: Kobo, commissionBps: number) {
  const commissionKobo = applyBps(amount, commissionBps);
  return { commissionKobo, providerEarningKobo: amount - commissionKobo };
}

/** Pro-rate `part` of `whole` onto `value` with integer floor. */
export function prorate(value: Kobo, part: Kobo, whole: Kobo): Kobo {
  if (whole === 0) return 0;
  return Math.floor((value * part) / whole);
}
