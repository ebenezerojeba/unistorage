"use client";

import * as React from "react";
import { Check, Footprints, Minus, Plus, Repeat, Truck, Wallet } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
import { formatNaira } from "@/lib/money";
import { cn, formatDate } from "@/lib/utils";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { Checkbox, Input, Label } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { AnimatedNumber } from "@/components/ui/animated-number";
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
  // While a new price loads, keep showing the last one (dimmed) instead of flashing a skeleton.
  const [lastQuote, setLastQuote] = React.useState<PublicQuote>();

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
        .then((r) => {
          setResult({ key, quote: r.quote });
          setLastQuote(r.quote);
        })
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

  const stepDone = [selected.length > 0, !!effectiveUnit && !!startDate, true];

  return (
    <div className="space-y-6">
      <Step n={1} title="What do you need?" done={stepDone[0]!}>
        <div className="space-y-2">
          {plans.map((p) => {
            const qty = quantities[p.id] ?? 0;
            return (
              <div
                key={p.id}
                className={cn(
                  "flex items-center justify-between gap-3 rounded-2xl border p-3 transition-[border-color,background-color] duration-200",
                  qty > 0 ? "border-primary/40 bg-secondary/50" : "border-border bg-card",
                )}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{p.name}</p>
                  <p className={cn("text-xs", p.availableToday > 0 ? "text-emerald" : "text-muted-foreground")}>
                    {p.availableToday > 0 ? `${p.availableToday} free today` : "Fully booked today"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <StepButton label={`Fewer ${p.name}`} onClick={() => setQty(p.id, qty - 1)} disabled={qty === 0}>
                    <Minus className="size-3.5" />
                  </StepButton>
                  <span className="tnum w-8 text-center font-display text-base font-bold" aria-live="polite" aria-label={`${qty} ${p.name}`}>
                    {qty}
                  </span>
                  <StepButton label={`More ${p.name}`} onClick={() => setQty(p.id, qty + 1)}>
                    <Plus className="size-3.5" />
                  </StepButton>
                </div>
              </div>
            );
          })}
        </div>
      </Step>

      <Step n={2} title="For how long?" done={stepDone[1]!}>
        <div className="space-y-3">
          <Segmented
            name="calc-unit"
            label="Pricing period"
            value={effectiveUnit?.value}
            onChange={(v) => setUnit(v)}
            options={UNITS.map((u) => ({ value: u.value, label: u.label, disabled: !offeredUnits.some((o) => o.value === u.value) }))}
          />
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="calc-count">Duration</Label>
              <div className="flex h-11 items-center gap-1 rounded-xl border border-input bg-card px-1">
                <StepButton label="Shorter" onClick={() => setCount(effectiveCount - 1)} disabled={!effectiveUnit || effectiveCount <= 1}>
                  <Minus className="size-3.5" />
                </StepButton>
                <input
                  id="calc-count"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={max}
                  value={effectiveCount}
                  onChange={(e) => setCount(Number(e.target.value))}
                  disabled={!effectiveUnit}
                  className="tnum w-10 bg-transparent text-center text-sm font-semibold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                />
                <StepButton label="Longer" onClick={() => setCount(effectiveCount + 1)} disabled={!effectiveUnit || effectiveCount >= max}>
                  <Plus className="size-3.5" />
                </StepButton>
              </div>
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="calc-start">Start date</Label>
              <Input id="calc-start" className="min-w-0" type="date" min={today} max={maxDate} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
          </div>
        </div>
      </Step>

      <Step n={3} title="Getting your things there" done={stepDone[2]!}>
        <fieldset className="space-y-2">
          <legend className="sr-only">Getting your belongings there</legend>
          <div className="grid grid-cols-2 gap-2">
            <ChoiceCard name="calc-fulfilment" checked={fulfilment === "drop_off"} onChange={() => setFulfilment("drop_off")} icon={Footprints} title="I'll drop them off" hint="During opening hours" />
            <ChoiceCard
              name="calc-fulfilment"
              checked={fulfilment === "pickup"}
              onChange={() => setFulfilment("pickup")}
              disabled={!pickupAvailable}
              icon={Truck}
              title="Pick them up"
              hint={pickupAvailable ? "From my address" : "Not offered here"}
            />
          </div>
          <label
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-2xl border p-3 text-sm transition-colors has-[:checked]:border-primary/40 has-[:checked]:bg-secondary/50",
              !pickupAvailable && "cursor-not-allowed opacity-50",
            )}
          >
            <Checkbox checked={returnDelivery} onChange={(e) => setReturnDelivery(e.target.checked)} disabled={!pickupAvailable} />
            <span>
              <span className="block font-semibold">Deliver them back at the end</span>
              <span className="text-xs text-muted-foreground">{pickupAvailable ? "Return delivery is priced separately" : "Not offered here"}</span>
            </span>
          </label>
        </fieldset>
        {recurringEligible && (
          <fieldset className="mt-4 space-y-2">
            <legend className="mb-2 text-sm font-semibold">How would you like to pay?</legend>
            <div className="grid grid-cols-2 gap-2">
              <ChoiceCard name="calc-billing" checked={billingMode === "upfront"} onChange={() => setBillingMode("upfront")} icon={Wallet} title="Pay in full" hint="One payment now" />
              <ChoiceCard name="calc-billing" checked={billingMode === "monthly_recurring"} onChange={() => setBillingMode("monthly_recurring")} icon={Repeat} title="Pay monthly" hint="Charged each month" />
            </div>
          </fieldset>
        )}
      </Step>

      <Step n={4} title="Review your price" done={!!quote?.bookable} last>
        <div className="rounded-2xl border border-border/80 bg-[#f8f5ef] p-4" aria-live="polite" aria-busy={loading}>
          {selected.length === 0 ? (
            <p className="text-sm text-muted-foreground">Choose at least one storage unit to see the price.</p>
          ) : offeredUnits.length === 0 ? (
            <p className="text-sm text-muted-foreground">These units don&apos;t share a pricing period. Book them separately.</p>
          ) : error ? (
            <Alert tone="error">{error}</Alert>
          ) : quote || lastQuote ? (
            <div className={cn("transition-opacity duration-200", loading && "opacity-55")}>
              <QuoteSummary quote={(quote ?? lastQuote)!} noun={effectiveUnit!.noun} />
            </div>
          ) : (
            <div className="space-y-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-6 w-2/3" />
            </div>
          )}
        </div>
      </Step>
      {request && children?.({ request, quote })}
    </div>
  );
}

function Step({ n, title, done, last, children }: { n: number; title: string; done: boolean; last?: boolean; children: React.ReactNode }) {
  return (
    <section className="relative pl-10" aria-label={`Step ${n}: ${title}`}>
      {!last && <span aria-hidden className="absolute bottom-[-1.5rem] left-[0.8rem] top-8 w-px bg-border" />}
      <span
        aria-hidden
        className={cn(
          "absolute left-0 top-0 grid size-[1.65rem] place-items-center rounded-full text-[0.72rem] font-bold transition-colors duration-300",
          done ? "bg-primary text-primary-foreground" : "border border-input bg-card text-muted-foreground",
        )}
      >
        {done ? <Check className="size-3.5" strokeWidth={3} /> : n}
      </span>
      <h3 className="mb-3 pt-0.5 font-display text-[0.95rem] font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function ChoiceCard({
  name, checked, onChange, disabled, icon: Icon, title, hint,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint: string;
}) {
  return (
    <label
      className={cn(
        "relative flex cursor-pointer flex-col gap-2 rounded-2xl border p-3 text-sm transition-[border-color,background-color,box-shadow] duration-200 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
        checked ? "border-primary bg-secondary/60 shadow-[0_0_0_1px_var(--primary)]" : "border-border bg-card hover:border-foreground/25",
        disabled && "cursor-not-allowed opacity-50 hover:border-border",
      )}
    >
      <input type="radio" name={name} className="sr-only" checked={checked} onChange={onChange} disabled={disabled} />
      <Icon className={cn("size-5", checked ? "text-primary" : "text-muted-foreground")} />
      <span>
        <span className="block font-semibold leading-tight">{title}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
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
        <div className="flex items-end justify-between gap-3 border-t border-dashed border-input pt-3">
          <dt className="font-semibold">Total</dt>
          <dd className="tnum font-display text-2xl font-bold tracking-tight">
            <AnimatedNumber value={quote.totalKobo} format={formatNaira} />
          </dd>
        </div>
      </dl>
      {quote.billingMode === "monthly_recurring" && quote.cycleAmountKobo != null && (
        <p className="rounded-xl bg-card p-3 text-xs leading-relaxed">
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
      <dd className={cn("tnum", strong && "font-semibold", large && "text-lg")}>{value}</dd>
    </div>
  );
}

function StepButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled} className="grid size-8 place-items-center rounded-full border border-input bg-card transition-[background-color,transform] hover:bg-muted active:scale-90 disabled:opacity-35">
      {children}
    </button>
  );
}
