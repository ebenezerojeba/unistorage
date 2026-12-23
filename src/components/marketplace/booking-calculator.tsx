"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
import { formatNaira } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { Checkbox, Input, Label, Select } from "@/components/ui/input";
import type { PublicQuote } from "@/modules/booking/quote";
import type { DurationUnit } from "@/modules/storage/constants";

export type CalculatorPlan = {
  id: string;
  name: string;
  kind: "item" | "space";
  dailyPriceKobo?: number;
  weeklyPriceKobo?: number;
  monthlyPriceKobo?: number;
  availableToday: number;
};

const UNITS: { value: DurationUnit; label: string; key: "dailyPriceKobo" | "weeklyPriceKobo" | "monthlyPriceKobo"; noun: [string, string] }[] = [
  { value: "daily", label: "Days", key: "dailyPriceKobo", noun: ["day", "days"] },
  { value: "weekly", label: "Weeks", key: "weeklyPriceKobo", noun: ["week", "weeks"] },
  { value: "monthly", label: "Months", key: "monthlyPriceKobo", noun: ["month", "months"] },
];

type Result = { key: string; quote?: PublicQuote; error?: string };

/**
 * Lets a customer explore prices and availability. Every figure shown comes
 * from the server's /api/quote; nothing is priced in the browser.
 */
export function BookingCalculator({
  listingId,
  plans,
  pickupAvailable,
  today,
  maxDate,
  maxDuration,
  children,
}: {
  listingId: string;
  plans: CalculatorPlan[];
  pickupAvailable: boolean;
  today: string;
  maxDate: string;
  maxDuration: Record<DurationUnit, number>;
  /** Rendered under the quote; receives the current valid quote request. */
  children?: (state: { request: QuoteRequest; quote?: PublicQuote }) => React.ReactNode;
}) {
  const [quantities, setQuantities] = React.useState<Record<string, number>>(() => (plans[0] ? { [plans[0].id]: 1 } : {}));
  const [unit, setUnit] = React.useState<DurationUnit>(() => UNITS.find((u) => plans[0]?.[u.key] != null)?.value ?? "monthly");
  const [count, setCount] = React.useState(1);
  const [startDate, setStartDate] = React.useState(today);
  const [fulfilment, setFulfilment] = React.useState<"drop_off" | "pickup">("drop_off");
  const [returnDelivery, setReturnDelivery] = React.useState(false);
  const [billingMode, setBillingMode] = React.useState<"upfront" | "monthly_recurring">("upfront");
  const [result, setResult] = React.useState<Result>();

  const selected = plans.filter((p) => (quantities[p.id] ?? 0) > 0);
  const offeredUnits = UNITS.filter((u) => selected.length > 0 && selected.every((p) => p[u.key] != null));
  const effectiveUnit = offeredUnits.find((u) => u.value === unit) ?? offeredUnits[0];
  const max = effectiveUnit ? maxDuration[effectiveUnit.value] : 1;
  const effectiveCount = Math.min(Math.max(1, Math.trunc(count) || 1), max);
  const recurringEligible = effectiveUnit?.value === "monthly" && effectiveCount >= 2;

  const request: QuoteRequest | null =
    effectiveUnit && startDate
      ? {
          listingId,
          items: selected.map((p) => ({ planId: p.id, quantity: quantities[p.id]! })),
          durationUnit: effectiveUnit.value,
          durationCount: effectiveCount,
          startDate,
          fulfilment,
          returnDelivery,
          billingMode: recurringEligible ? billingMode : "upfront",
        }
      : null;
  const key = request ? JSON.stringify(request) : "";

  React.useEffect(() => {
    if (!key) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      api<{ quote: PublicQuote }>("/api/quote", { body: JSON.parse(key), signal: ctrl.signal })
        .then((r) => setResult({ key, quote: r.quote }))
        .catch((err: unknown) => {
          if (ctrl.signal.aborted) return;
          setResult({ key, error: err instanceof ApiError || err instanceof Error ? err.message : "Couldn't calculate the price" });
        });
    }, 300);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [key]);

  const loading = !!request && result?.key !== key;
  const quote = result?.key === key ? result.quote : undefined;
  const error = result?.key === key ? result.error : undefined;

  function setQty(id: string, qty: number) {
    setQuantities((q) => ({ ...q, [id]: Math.max(0, Math.min(1000, qty)) }));
  }

  return (
    <div className="space-y-5">
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">What do you need?</legend>
        {plans.map((p) => {
          const qty = quantities[p.id] ?? 0;
          return (
            <div key={p.id} className="flex items-center justify-between gap-3 rounded-lg border p-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{p.name}</p>
                <p className="text-xs text-muted-foreground">{p.availableToday > 0 ? `${p.availableToday} free today` : "Fully booked today"}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <StepButton label={`Fewer ${p.name}`} onClick={() => setQty(p.id, qty - 1)} disabled={qty === 0}>
                  <Minus className="size-3.5" />
                </StepButton>
                <span className="w-7 text-center text-sm tabular-nums" aria-live="polite" aria-label={`${qty} ${p.name}`}>
                  {qty}
                </span>
                <StepButton label={`More ${p.name}`} onClick={() => setQty(p.id, qty + 1)}>
                  <Plus className="size-3.5" />
                </StepButton>
              </div>
            </div>
          );
        })}
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="calc-count">Duration</Label>
          <Input id="calc-count" type="number" min={1} max={max} value={effectiveCount} onChange={(e) => setCount(Number(e.target.value))} disabled={!effectiveUnit} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="calc-unit">Period</Label>
          <Select id="calc-unit" value={effectiveUnit?.value ?? ""} onChange={(e) => setUnit(e.target.value as DurationUnit)} disabled={offeredUnits.length === 0}>
            {offeredUnits.length === 0 && <option value="">—</option>}
            {offeredUnits.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="calc-start">Start date</Label>
        <Input id="calc-start" type="date" min={today} max={maxDate} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">Getting your belongings there</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="calc-fulfilment" className="size-4 accent-primary" checked={fulfilment === "drop_off"} onChange={() => setFulfilment("drop_off")} /> I&apos;ll drop them off
        </label>
        <label className={`flex items-center gap-2 text-sm ${pickupAvailable ? "" : "text-muted-foreground"}`}>
          <input type="radio" name="calc-fulfilment" className="size-4 accent-primary" checked={fulfilment === "pickup"} onChange={() => setFulfilment("pickup")} disabled={!pickupAvailable} />
          Pick them up from my address{!pickupAvailable && " (not available here)"}
        </label>
        <label className={`flex items-center gap-2 text-sm ${pickupAvailable ? "" : "text-muted-foreground"}`}>
          <Checkbox checked={returnDelivery} onChange={(e) => setReturnDelivery(e.target.checked)} disabled={!pickupAvailable} /> Deliver them back to me at the end
        </label>
      </fieldset>

      {recurringEligible && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">How would you like to pay?</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="calc-billing" className="size-4 accent-primary" checked={billingMode === "upfront"} onChange={() => setBillingMode("upfront")} /> Pay in full now
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="calc-billing" className="size-4 accent-primary" checked={billingMode === "monthly_recurring"} onChange={() => setBillingMode("monthly_recurring")} /> Pay monthly
          </label>
        </fieldset>
      )}

      <div className="rounded-lg bg-muted/60 p-4" aria-live="polite" aria-busy={loading}>
        {selected.length === 0 ? (
          <p className="text-sm text-muted-foreground">Choose at least one storage unit to see the price.</p>
        ) : offeredUnits.length === 0 ? (
          <p className="text-sm text-muted-foreground">These units don&apos;t share a pricing period. Book them separately.</p>
        ) : loading ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-6 w-2/3" />
          </div>
        ) : error ? (
          <Alert tone="error">{error}</Alert>
        ) : quote ? (
          <QuoteSummary quote={quote} noun={effectiveUnit!.noun} />
        ) : null}
      </div>
      {request && children?.({ request, quote })}
    </div>
  );
}

export type QuoteRequest = {
  listingId: string;
  items: { planId: string; quantity: number }[];
  durationUnit: DurationUnit;
  durationCount: number;
  startDate: string;
  fulfilment: "drop_off" | "pickup";
  returnDelivery: boolean;
  billingMode: "upfront" | "monthly_recurring";
};

export function QuoteSummary({ quote, noun }: { quote: PublicQuote; noun: [string, string] }) {
  const period = `${quote.durationCount} ${quote.durationCount === 1 ? noun[0] : noun[1]}`;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        {formatDate(quote.startDate)} – {formatDate(quote.endDate)} ({quote.days} {quote.days === 1 ? "day" : "days"})
      </p>
      <dl className="space-y-1.5">
        {quote.lines.map((l) => (
          <Row key={l.planId} label={`${l.quantity} × ${l.name} × ${period}`} hint={`${formatNaira(l.unitPriceKobo)} per ${noun[0]} each`} value={formatNaira(l.lineTotalKobo)} />
        ))}
        <Row label="Storage" value={formatNaira(quote.storageSubtotalKobo)} strong />
        {quote.pickupFeeKobo > 0 && <Row label="Pickup (transport)" value={formatNaira(quote.pickupFeeKobo)} />}
        {quote.returnDeliveryFeeKobo > 0 && <Row label="Return delivery (transport)" value={formatNaira(quote.returnDeliveryFeeKobo)} />}
        <div className="border-t pt-2">
          <Row label="Total" value={formatNaira(quote.totalKobo)} strong large />
        </div>
      </dl>
      {quote.billingMode === "monthly_recurring" && quote.cycleAmountKobo != null && (
        <p className="rounded-md bg-card p-2.5 text-xs">
          Pay <strong>{formatNaira(quote.firstChargeKobo)}</strong> today, then <strong>{formatNaira(quote.cycleAmountKobo)}</strong> each month for {quote.durationCount - 1} more{" "}
          {quote.durationCount - 1 === 1 ? "month" : "months"}.
        </p>
      )}
      {quote.problems.length > 0 && (
        <Alert tone="warning" title="Not enough space for these dates">
          <ul className="list-disc pl-4">
            {quote.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Alert>
      )}
      <p className="text-xs text-muted-foreground">Prices are calculated by STORESPACE and locked into your booking when you book.</p>
    </div>
  );
}

function Row({ label, hint, value, strong, large }: { label: string; hint?: string; value: string; strong?: boolean; large?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className={strong ? "font-medium" : "text-muted-foreground"}>
        {label}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </dt>
      <dd className={`${strong ? "font-semibold" : ""} ${large ? "text-lg" : ""} tabular-nums`}>{value}</dd>
    </div>
  );
}

function StepButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled} className="flex size-7 items-center justify-center rounded-md border bg-card hover:bg-muted disabled:opacity-40">
      {children}
    </button>
  );
}
