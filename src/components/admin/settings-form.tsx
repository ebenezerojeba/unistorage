"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";

type Values = { commissionPercent: string; pickupFee: string; returnDeliveryFee: string; bookingHoldMinutes: string; collectionCodeTtlMinutes: string; settlementHoldDays: string };

/** Admin platform settings. Values are sent as text; the server converts them to basis points and kobo. */
export function SettingsForm({ initial }: { initial: Values }) {
  const [v, setV] = React.useState(initial);
  const form = useApiForm<{ changed: string[] }>({ endpoint: "/api/admin/settings", method: "PATCH", success: "Settings saved" });
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const fields: { k: keyof Values; label: string; hint: string; mode: "decimal" | "numeric" }[] = [
    { k: "commissionPercent", label: "Platform commission (%)", hint: "Applies to storage only, on new bookings. Existing bookings keep the rate they were booked at.", mode: "decimal" },
    { k: "pickupFee", label: "Pickup fee (₦)", hint: "Charged at checkout when the customer chooses platform pickup.", mode: "decimal" },
    { k: "returnDeliveryFee", label: "Return delivery fee (₦)", hint: "Charged at checkout when the customer adds return delivery.", mode: "decimal" },
    { k: "bookingHoldMinutes", label: "Checkout hold (minutes)", hint: "How long space is held while the customer pays.", mode: "numeric" },
    { k: "collectionCodeTtlMinutes", label: "Collection code lifetime (minutes)", hint: "Counted from the scheduled time or approval, whichever is later.", mode: "numeric" },
    { k: "settlementHoldDays", label: "Settlement hold (days)", hint: "Payments can go into a provider payout this many days after they're received.", mode: "numeric" },
  ];
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void form.submit(v);
      }}
      noValidate
      className="grid max-w-2xl gap-4 sm:grid-cols-2"
    >
      {form.problem && !Object.keys(form.errors).length && <Alert tone="error" className="sm:col-span-2">{form.problem}</Alert>}
      {fields.map((f) => (
        <Field key={f.k} label={f.label} htmlFor={`st-${f.k}`} hint={f.hint} error={form.errors[f.k]} required>
          <Input id={`st-${f.k}`} inputMode={f.mode} value={v[f.k]} onChange={set(f.k)} aria-invalid={!!form.errors[f.k]} />
        </Field>
      ))}
      <div className="sm:col-span-2">
        <Button type="submit" loading={form.busy}>
          Save settings
        </Button>
      </div>
    </form>
  );
}
