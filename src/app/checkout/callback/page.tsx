import type { Metadata } from "next";
import Link from "next/link";
import { Clock, XCircle } from "lucide-react";
import { BookingProgress } from "@/components/booking/booking-progress";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatNaira } from "@/lib/money";
import { sp } from "@/lib/search-params";
import { requirePageUser } from "@/modules/auth/session";
import { Booking } from "@/modules/booking/model";
import { Payment } from "@/modules/payment/model";
import { verifyAndApply } from "@/modules/payment/service";

export const metadata: Metadata = { title: "Payment status", robots: { index: false } };

/**
 * Paystack sends the customer back here. Arriving here proves nothing: we
 * ask Paystack for the transaction's real status, server-side, and show what
 * the database says afterwards.
 */
export default async function PaymentCallbackPage({ searchParams }: PageProps<"/checkout/callback">) {
  const q = await searchParams;
  const reference = sp(q.reference) ?? sp(q.trxref);
  const user = await requirePageUser(["customer"], reference ? `/checkout/callback?reference=${encodeURIComponent(reference)}` : undefined);
  const payment = reference && reference.length <= 80 ? await Payment.findOne({ reference, customer: user.id }).select("_id processedAt booking purpose").lean() : null;
  if (!payment) {
    return <Status icon="error" title="We couldn't find this payment" body="If money left your account, it will show on your bookings page shortly. Contact support if it doesn't." href="/customer/bookings" cta="My bookings" />;
  }

  let gatewayDown = false;
  if (!payment.processedAt) {
    try {
      await verifyAndApply(reference!);
    } catch (err) {
      gatewayDown = true;
      console.error("[callback] verify failed", reference, err instanceof Error ? err.message : err);
    }
  }
  const [fresh, booking] = await Promise.all([
    Payment.findById(payment._id).select("status processedAt amountKobo requiresManualReview gatewayResponse purpose").lean(),
    Booking.findById(payment.booking).select("reference status").lean(),
  ]);
  const href = payment.purpose === "subscription_renewal" ? "/customer/subscriptions" : `/customer/bookings/${payment.booking}`;

  if (fresh?.processedAt && fresh.requiresManualReview) {
    return <Status icon="pending" title="Payment received, but needs a check" body={`We received ${formatNaira(fresh.amountKobo)}, but the booking couldn't be confirmed automatically. Our team has been alerted and you'll be refunded if we can't confirm it.`} href={href} cta="View booking" />;
  }
  if (fresh?.processedAt) {
    return (
      <Status
        icon="success"
        title={payment.purpose === "subscription_renewal" ? "Monthly payment received" : "Booking confirmed"}
        body={`We received ${formatNaira(fresh.amountKobo)}${booking ? ` for booking ${booking.reference}` : ""}. A confirmation has been sent to you.`}
        href={href}
        cta={payment.purpose === "subscription_renewal" ? "View subscriptions" : "View booking & address"}
      />
    );
  }
  if (gatewayDown) {
    return <Status icon="pending" title="We're confirming your payment" body="We couldn't reach Paystack just now. If you paid, your booking will be confirmed automatically within a few minutes; you don't need to pay again." href={href} cta="View booking" />;
  }
  return (
    <Status
      icon="error"
      title="Payment not completed"
      body={`${fresh?.gatewayResponse ? `Paystack says: "${fresh.gatewayResponse}". ` : ""}No money was taken for this booking. Your space is held for a short while, so you can try again.`}
      href={href}
      cta="Try again"
    />
  );
}

function Status({ icon, title, body, href, cta }: { icon: "success" | "pending" | "error"; title: string; body: string; href: string; cta: string }) {
  const Icon = icon === "pending" ? Clock : XCircle;
  return (
    <div className="mx-auto max-w-xl space-y-8">
      <BookingProgress current={icon === "success" ? 3 : 2} />
      <Card className="rounded-3xl shadow-lift">
        <CardContent className="space-y-5 px-6 pb-10 pt-10 text-center sm:px-10">
          {icon === "success" ? (
            <SuccessMark />
          ) : (
            <span className={`mx-auto grid size-16 place-items-center rounded-full ${icon === "pending" ? "bg-[#fbf1e1] text-warning" : "bg-[#fbe9e7] text-destructive"}`}>
              <Icon className="size-8" aria-hidden />
            </span>
          )}
          <h1 className="animate-fade-up text-2xl font-bold [animation-delay:250ms] sm:text-3xl">{title}</h1>
          <p className="animate-fade-up mx-auto max-w-md leading-relaxed text-muted-foreground [animation-delay:350ms]">{body}</p>
          <div className="animate-fade-up [animation-delay:450ms]">
            <Button asChild size="lg">
              <Link href={href}>{cta}</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/** A check that draws itself once: confirmation feels deliberate, and it's CSS only. */
function SuccessMark() {
  return (
    <span className="relative mx-auto grid size-20 place-items-center">
      <span aria-hidden className="absolute inset-0 animate-[ring-pop_0.9s_var(--ease-out-quint)_both] rounded-full bg-secondary" />
      <svg viewBox="0 0 52 52" className="relative size-20" aria-hidden>
        <circle cx="26" cy="26" r="24" fill="none" stroke="var(--primary)" strokeWidth="2.5" className="[stroke-dasharray:151] [stroke-dashoffset:151] animate-[draw_0.7s_var(--ease-out-quint)_0.1s_forwards]" />
        <path d="M15 27.5l7 7 15-16" fill="none" stroke="var(--primary)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="[stroke-dasharray:36] [stroke-dashoffset:36] animate-[draw_0.45s_var(--ease-out-quint)_0.65s_forwards]" />
      </svg>
      <span className="sr-only">Success</span>
    </span>
  );
}
