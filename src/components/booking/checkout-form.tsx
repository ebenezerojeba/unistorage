"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { z } from "zod";
import { Lock } from "lucide-react";
import { api, ApiError, applyFieldErrors } from "@/lib/api-client";
import { formatNaira } from "@/lib/money";
import { addressInputSchema } from "@/modules/booking/schemas";
import type { CheckoutRequest } from "@/modules/booking/checkout-params";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Checkbox, Input, Textarea } from "@/components/ui/input";

const formSchema = z.object({
  pickupAddress: addressInputSchema.optional(),
  pickupDate: z.string().optional(),
  customerNotes: z.string().trim().max(1000).optional(),
  acceptTerms: z.boolean().refine((v) => v, { error: "Please accept the terms to continue" }),
});
type In = z.input<typeof formSchema>;

/**
 * Collects what the quote doesn't: pickup address, notes and consent. Sends
 * the booking choices only; the server prices and holds the space, then we
 * go to Paystack's hosted checkout.
 */
export function CheckoutForm({
  request,
  user,
  totalKobo,
  holdMinutes,
  recurring,
}: {
  request: CheckoutRequest;
  user: { name: string; phone?: string };
  totalKobo: number;
  holdMinutes: number;
  recurring: boolean;
}) {
  const router = useRouter();
  const pickup = request.fulfilment === "pickup";
  const [problem, setProblem] = React.useState<string>();
  const { register, handleSubmit, formState, setError } = useForm<In>({
    resolver: zodResolver(pickup ? formSchema.required({ pickupAddress: true }) : formSchema.omit({ pickupAddress: true })),
    defaultValues: { acceptTerms: false, customerNotes: "", ...(pickup ? { pickupDate: request.startDate, pickupAddress: { line: "", area: "", city: "Lagos", state: "Lagos", contactPhone: user.phone ?? "" } } : {}) },
  });
  const e = formState.errors;
  const a = e.pickupAddress;

  const onSubmit = handleSubmit(async (values) => {
    setProblem(undefined);
    try {
      const res = await api<{ bookingId: string; authorizationUrl?: string; paymentError?: string }>("/api/bookings", { body: { ...request, ...values } });
      if (res.authorizationUrl) {
        window.location.assign(res.authorizationUrl);
        return;
      }
      toast.error(res.paymentError ?? "We couldn't open the payment page. Your space is held: try paying again.");
      router.push(`/customer/bookings/${res.bookingId}`);
    } catch (err) {
      // Only form-field validation errors map onto inputs; capacity conflicts etc. are shown as a message.
      if (err instanceof ApiError && err.status === 422 && err.fieldErrors.every((f) => f.path.startsWith("pickupAddress") || f.path === "pickupDate" || f.path === "acceptTerms" || f.path === "customerNotes") && applyFieldErrors(err, setError)) return;
      setProblem(err instanceof ApiError || err instanceof Error ? err.message : "Couldn't create the booking");
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Booking as <span className="font-medium text-foreground">{user.name}</span>.
      </p>

      {pickup && (
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-medium">Where should we pick your belongings up?</legend>
          <Field label="Street address" htmlFor="pa-line" error={a?.line?.message} required className="sm:col-span-2">
            <Input id="pa-line" autoComplete="street-address" aria-invalid={!!a?.line} {...register("pickupAddress.line")} />
          </Field>
          <Field label="Area" htmlFor="pa-area" error={a?.area?.message} required>
            <Input id="pa-area" placeholder="e.g. Akoka" aria-invalid={!!a?.area} {...register("pickupAddress.area")} />
          </Field>
          <Field label="City" htmlFor="pa-city" error={a?.city?.message} required>
            <Input id="pa-city" autoComplete="address-level2" aria-invalid={!!a?.city} {...register("pickupAddress.city")} />
          </Field>
          <Field label="State" htmlFor="pa-state" error={a?.state?.message} required>
            <Input id="pa-state" autoComplete="address-level1" aria-invalid={!!a?.state} {...register("pickupAddress.state")} />
          </Field>
          <Field label="Contact phone on the day" htmlFor="pa-phone" error={a?.contactPhone?.message} required>
            <Input id="pa-phone" type="tel" autoComplete="tel" aria-invalid={!!a?.contactPhone} {...register("pickupAddress.contactPhone")} />
          </Field>
          <Field label="Preferred pickup day" htmlFor="pa-date" error={e.pickupDate?.message} hint="On or after your start date. We'll confirm the time." required>
            <Input id="pa-date" type="date" min={request.startDate} aria-invalid={!!e.pickupDate} {...register("pickupDate")} />
          </Field>
          <p className="text-xs text-muted-foreground sm:col-span-2">Your address is only shared with STORESPACE and the logistics partner handling the pickup, never with the storage provider.</p>
        </fieldset>
      )}

      <Field label="Anything the provider should know? (optional)" htmlFor="notes" error={e.customerNotes?.message} hint="e.g. what you're storing or when you plan to drop off">
        <Textarea id="notes" rows={3} maxLength={1000} {...register("customerNotes")} />
      </Field>

      <div className="space-y-1.5">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox className="mt-0.5" aria-invalid={!!e.acceptTerms} {...register("acceptTerms")} />
          <span>
            I agree to the{" "}
            <Link href="/terms" target="_blank" className="underline">
              terms of service
            </Link>{" "}
            and won&apos;t store prohibited items (perishables, hazardous materials, weapons or anything illegal).
          </span>
        </label>
        {e.acceptTerms && (
          <p role="alert" className="text-xs text-destructive">
            {e.acceptTerms.message}
          </p>
        )}
      </div>

      {problem && <Alert tone="error">{problem}</Alert>}

      <Button type="submit" size="lg" className="w-full" loading={formState.isSubmitting}>
        <Lock aria-hidden /> Pay {formatNaira(totalKobo)} with Paystack
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        We hold your space for {holdMinutes} minutes while you pay.
        {recurring && " Monthly payments need a card; it will be charged automatically each month."}
      </p>
    </form>
  );
}
