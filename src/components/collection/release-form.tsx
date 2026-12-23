"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { KeyRound, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";

/**
 * Provider: release items against the customer's one-time code, or against
 * the token from their QR code (scan mode). Nothing is released unless the
 * server verifies the credential.
 */
export function ReleaseForm({ requestId, collectorName, token, driver }: { requestId: string; collectorName: string; token?: string; driver?: boolean }) {
  const router = useRouter();
  const [code, setCode] = React.useState("");
  const [releasedTo, setReleasedTo] = React.useState(driver ? "" : collectorName);
  const form = useApiForm<{ itemsReleased: number }>({
    endpoint: `/api/provider/collections/${requestId}/release`,
    success: "Verified. Hand the items over.",
    onDone: () => router.replace(`/provider/collections/${requestId}`),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void form.submit(token ? { token, releasedTo } : { code, releasedTo });
      }}
      noValidate
      className="space-y-4"
    >
      {token ? (
        <Alert tone="info" title="QR code scanned">
          Check the collector&apos;s ID, then confirm to release the items. The QR code stops working once used.
        </Alert>
      ) : (
        <Field
          label={driver ? "Driver's hand-over code" : "Customer's collection code"}
          htmlFor="rel-code"
          required
          error={form.errors.code}
          hint={driver ? "STORESPACE gave the driver a 6-digit code. Don't hand anything over without it." : "Ask for the 6-digit code from their booking page. Never accept it over the phone from someone else."}
        >
          <Input
            id="rel-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            className="max-w-48 font-mono text-lg tracking-[0.3em]"
            aria-invalid={!!form.errors.code}
          />
        </Field>
      )}
      <Field label="Handed to" htmlFor="rel-to" required error={form.errors.releasedTo} hint={driver ? "The driver's name, as on their ID." : `The customer named ${collectorName}. Check their ID matches.`}>
        <Input id="rel-to" value={releasedTo} onChange={(e) => setReleasedTo(e.target.value)} maxLength={160} />
      </Field>
      {form.problem && <Alert tone="error">{form.problem}</Alert>}
      <Button type="submit" loading={form.busy} disabled={!token && code.length !== 6}>
        {token ? <QrCode aria-hidden /> : <KeyRound aria-hidden />} Verify and release
      </Button>
    </form>
  );
}
