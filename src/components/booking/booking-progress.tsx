import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const STEPS = ["Choose storage", "Your details", "Pay", "Confirmed"] as const;

/**
 * Where the customer is in the booking journey. Choosing units, dates and transport all
 * happen on the listing page, so the whole journey is only four stops.
 */
export function BookingProgress({ current }: { current: 0 | 1 | 2 | 3 }) {
  return (
    <nav aria-label="Booking progress">
      <ol className="flex items-center gap-2 sm:gap-3">
        {STEPS.map((label, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={label} className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3" aria-current={active ? "step" : undefined}>
              <span
                className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold transition-colors duration-500",
                  done && "bg-primary text-primary-foreground",
                  active && "bg-primary text-primary-foreground ring-4 ring-primary/15",
                  !done && !active && "border border-input bg-card text-muted-foreground",
                )}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : i + 1}
              </span>
              <span className={cn("hidden truncate text-sm font-medium sm:block", active ? "text-foreground" : "text-muted-foreground")}>
                {label}
                {done && <span className="sr-only"> (done)</span>}
              </span>
              {i < STEPS.length - 1 && (
                <span aria-hidden className="relative h-px min-w-4 flex-1 overflow-hidden bg-border">
                  <span className={cn("absolute inset-0 origin-left bg-primary transition-transform duration-700 ease-(--ease-out-quint)", done ? "scale-x-100" : "scale-x-0")} />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-sm font-medium sm:hidden">
        Step {current + 1} of {STEPS.length}: {STEPS[current]}
      </p>
    </nav>
  );
}
