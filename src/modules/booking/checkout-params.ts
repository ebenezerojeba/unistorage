import type { DurationUnit } from "@/modules/storage/constants";

/**
 * The booking request carried from the listing page to /checkout in the URL.
 * It holds choices only (units, dates, options), never prices: checkout
 * re-quotes everything on the server.
 */
export type CheckoutRequest = {
  listingId: string;
  items: { planId: string; quantity: number }[];
  durationUnit: DurationUnit;
  durationCount: number;
  startDate: string;
  fulfilment: "drop_off" | "pickup";
  returnDelivery: boolean;
  billingMode: "upfront" | "monthly_recurring";
};

export function checkoutQuery(r: CheckoutRequest): string {
  const q = new URLSearchParams({
    listing: r.listingId,
    items: r.items.map((i) => `${i.planId}:${i.quantity}`).join(","),
    unit: r.durationUnit,
    count: String(r.durationCount),
    start: r.startDate,
    fulfilment: r.fulfilment,
    billing: r.billingMode,
  });
  if (r.returnDelivery) q.set("return", "1");
  return q.toString();
}

/** Loose parse; the result is validated with quoteSchema on the server. */
export function parseCheckoutQuery(sp: Record<string, string | string[] | undefined>) {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  return {
    listingId: one("listing") ?? "",
    items: (one("items") ?? "")
      .split(",")
      .filter(Boolean)
      .slice(0, 10)
      .map((pair) => {
        const [planId = "", qty = ""] = pair.split(":");
        return { planId, quantity: Number(qty) };
      }),
    durationUnit: one("unit") ?? "",
    durationCount: Number(one("count")),
    startDate: one("start") ?? "",
    fulfilment: one("fulfilment") ?? "drop_off",
    returnDelivery: one("return") === "1",
    billingMode: one("billing") ?? "upfront",
  };
}
