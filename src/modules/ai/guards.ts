/**
 * Guardrails applied to model output after it is generated. They are code,
 * not prompt instructions: whatever the model writes, a naira amount that our
 * own services didn't produce is removed, listing ids our tools didn't return
 * are dropped, and links must point inside the app.
 */
import { z, type ZodType } from "zod";

const AMOUNT = /(?:₦|\bNGN\s?|\bN(?=\d))\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s?(k|m|million)\b)?|\b(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s?(k|m|million))?\s?naira\b/gi;

function toKobo(whole: string, frac: string | undefined, suffix: string | undefined): number {
  const base = Number(whole.replace(/,/g, "")) * 100 + (frac ? Number(frac.padEnd(2, "0")) : 0);
  const s = suffix?.trim().toLowerCase();
  if (s === "k") return base * 1_000;
  if (s === "m" || s === "million") return base * 1_000_000;
  return base;
}

/** Every naira amount written in a piece of text, in kobo. */
export function nairaAmountsIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(AMOUNT)) {
    if (m[1]) out.push(toKobo(m[1], m[2], m[3]));
    else if (m[4]) out.push(toKobo(m[4], m[5], m[6]));
  }
  return out;
}

/**
 * Replace any naira amount that isn't one our services returned. The model
 * may repeat a real quote; it may not invent or "estimate" a price.
 */
export function redactUnverifiedAmounts(text: string, allowedKobo: ReadonlySet<number>, replacement = "[price removed: see the details below]") {
  let redacted = 0;
  const out = text.replace(AMOUNT, (match, w1, f1, s1, w2, f2, s2) => {
    const kobo = w1 ? toKobo(w1, f1, s1) : toKobo(w2, f2, s2);
    if (allowedKobo.has(kobo)) return match;
    redacted++;
    return replacement;
  });
  return { text: out, redacted };
}

/** Collect every amount our tools put in front of the model: `…Kobo` numbers and ₦ strings. */
export function collectAmounts(value: unknown, into = new Set<number>()): Set<number> {
  if (typeof value === "number") return into;
  if (typeof value === "string") {
    for (const k of nairaAmountsIn(value)) into.add(k);
    return into;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectAmounts(v, into);
    return into;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === "number" && /kobo$/i.test(k) && Number.isSafeInteger(v)) into.add(v);
      else collectAmounts(v, into);
    }
  }
  return into;
}

/** Collect every 24-hex id under a `listingId`/`id` key in tool output. */
export function collectListingIds(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) collectListingIds(v, into);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "listingId" && typeof v === "string" && /^[a-f\d]{24}$/i.test(v)) into.add(v.toLowerCase());
      else collectListingIds(v, into);
    }
  }
  return into;
}

/** Only relative links into the given part of the app, no protocol tricks or traversal. */
export function safeInternalLink(href: string, prefixes: readonly string[]): string | null {
  const h = href.trim();
  if (!/^\/[a-z0-9\-/?=&_.%]*$/i.test(h) || h.startsWith("//") || h.includes("..")) return null;
  const path = h.split("?")[0]!;
  return prefixes.some((p) => path === p || path.startsWith(`${p}/`)) ? h : null;
}

const UNSUPPORTED_KEYWORDS = new Set(["$schema", "minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "pattern", "format", "default"]);

/**
 * JSON Schema for OpenAI strict structured output, from a Zod schema. Length
 * and range limits are stripped (strict mode doesn't accept all of them);
 * Zod enforces them again when the output comes back.
 */
export function strictJsonSchema(schema: ZodType): Record<string, unknown> {
  const raw = z.toJSONSchema(schema, { target: "draft-7", io: "input" });
  const clean = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(clean);
    if (!node || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) if (!UNSUPPORTED_KEYWORDS.has(k)) out[k] = clean(v);
    return out;
  };
  return clean(raw) as Record<string, unknown>;
}

/** Trim a string to a length, on a word boundary where possible. */
export function clip(text: string, max: number) {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${sp > max * 0.6 ? cut.slice(0, sp) : cut}…`;
}
