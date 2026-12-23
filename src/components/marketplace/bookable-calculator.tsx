"use client";

import Link from "next/link";
import { CalendarCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checkoutQuery } from "@/modules/booking/checkout-params";
import { BookingCalculator, type CalculatorPlan } from "./booking-calculator";
import type { DurationUnit } from "@/modules/storage/constants";

/** The price calculator plus the Book button that leads to checkout. */
export function BookableCalculator({
  viewer,
  ...props
}: {
  viewer: "anonymous" | "customer" | "provider" | "admin";
  listingId: string;
  plans: CalculatorPlan[];
  pickupAvailable: boolean;
  today: string;
  maxDate: string;
  maxDuration: Record<DurationUnit, number>;
}) {
  return (
    <BookingCalculator {...props}>
      {({ request, quote }) => {
        if (viewer === "provider" || viewer === "admin") {
          return <p className="text-xs text-muted-foreground">Sign in with a customer account to book storage.</p>;
        }
        const ready = !!quote?.bookable && quote.listingId === request.listingId;
        const href = `/checkout?${checkoutQuery(request)}`;
        return (
          <div className="space-y-2">
            {ready ? (
              <Button asChild className="w-full" size="lg">
                <Link href={viewer === "anonymous" ? `/login?next=${encodeURIComponent(href)}` : href}>
                  <CalendarCheck aria-hidden /> {viewer === "anonymous" ? "Sign in to book" : "Continue to book"}
                </Link>
              </Button>
            ) : (
              <Button className="w-full" size="lg" disabled>
                <CalendarCheck aria-hidden /> Continue to book
              </Button>
            )}
            <p className="text-center text-xs text-muted-foreground">You won&apos;t be charged until you pay securely with Paystack.</p>
          </div>
        );
      }}
    </BookingCalculator>
  );
}
