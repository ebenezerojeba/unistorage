import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { QuoteSummary } from "@/components/marketplace/booking-calculator";
import { UNIT_NOUNS } from "@/components/booking/booking-labels";
import { CheckoutForm } from "@/components/booking/checkout-form";
import { BookingProgress } from "@/components/booking/booking-progress";
import { AppError } from "@/lib/errors";
import { requirePageUser } from "@/modules/auth/session";
import { checkoutQuery, parseCheckoutQuery } from "@/modules/booking/checkout-params";
import { publicQuote, loadBookableListing } from "@/modules/booking/quote";
import { quoteSchema } from "@/modules/booking/schemas";
import { getSettings } from "@/modules/admin/settings";
import { StorageListing, StorageLocation } from "@/modules/storage/model";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

export default async function CheckoutPage({ searchParams }: PageProps<"/checkout">) {
  const sp = await searchParams;
  const parsed = quoteSchema.safeParse(parseCheckoutQuery(sp));
  const here = parsed.success ? `/checkout?${checkoutQuery(parsed.data)}` : "/checkout";
  const user = await requirePageUser(["customer"], here);

  if (!parsed.success) {
    return (
      <Problem title="This booking link is incomplete" body="Go back to the storage listing and choose your units and dates again." />
    );
  }
  let quote;
  try {
    quote = await publicQuote(parsed.data);
  } catch (err) {
    if (err instanceof AppError) return <Problem title="We can't book this" body={err.message} />;
    throw err;
  }
  const { listing } = await loadBookableListing(parsed.data.listingId);
  const [location, settings, slug] = await Promise.all([
    StorageLocation.findById(listing.location).select("name area city").lean(),
    getSettings(),
    StorageListing.findById(listing._id).select("slug").lean(),
  ]);
  const backHref = `/storage/${slug?.slug ?? ""}`;

  return (
    <div className="space-y-8">
      <BookingProgress current={1} />
      <div>
        <Link href={backHref} className="text-sm font-medium text-muted-foreground hover:text-foreground">
          ← Back to listing
        </Link>
        <h1 className="mt-2 text-[clamp(1.8rem,3vw,2.4rem)] font-bold leading-tight">Confirm your booking</h1>
        <p className="mt-1 text-muted-foreground">Check the details, then pay securely with Paystack.</p>
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle>Your details</CardTitle>
          </CardHeader>
          <CardContent>
            {quote.bookable ? (
              <CheckoutForm
                request={parsed.data}
                user={{ name: user.name, phone: user.phone }}
                totalKobo={quote.firstChargeKobo}
                holdMinutes={settings.bookingHoldMinutes}
                recurring={quote.billingMode === "monthly_recurring"}
              />
            ) : (
              <Alert tone="warning" title="Not enough space for these dates">
                {quote.problems.join(" ")}{" "}
                <Link href={backHref} className="font-medium underline">
                  Choose different dates or units
                </Link>
              </Alert>
            )}
          </CardContent>
        </Card>
        <aside className="space-y-4 md:sticky md:top-24 md:self-start">
          <Card className="rounded-3xl shadow-lift">
            <CardHeader>
              <CardTitle className="text-lg">{listing.title}</CardTitle>
              {location && (
                <p className="text-sm text-muted-foreground">
                  {location.name} · {location.area}, {location.city}
                </p>
              )}
            </CardHeader>
            <CardContent>
              <QuoteSummary quote={quote} noun={UNIT_NOUNS[quote.durationUnit]} />
            </CardContent>
          </Card>
          <p className="flex gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden />
            Payments are processed by Paystack. STORESPACE never sees or stores your card number.
          </p>
        </aside>
      </div>
    </div>
  );
}

function Problem({ title, body }: { title: string; body: string }) {
  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <Alert tone="warning" title={title}>
          {body}
        </Alert>
        <Button asChild variant="outline">
          <Link href="/search">Find storage</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
