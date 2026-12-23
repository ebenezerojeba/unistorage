import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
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
  const Icon = icon === "success" ? CheckCircle2 : icon === "pending" ? Clock : XCircle;
  const color = icon === "success" ? "text-primary" : icon === "pending" ? "text-amber-600" : "text-destructive";
  return (
    <Card className="mx-auto max-w-lg">
      <CardContent className="space-y-4 pt-8 text-center">
        <Icon className={`mx-auto size-12 ${color}`} aria-hidden />
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{body}</p>
        <Button asChild>
          <Link href={href}>{cta}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
