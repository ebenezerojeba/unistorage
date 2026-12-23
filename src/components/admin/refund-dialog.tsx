"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import { formatNaira, koboToNairaString } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";

/**
 * Admin refund of the storage or the transport part of a payment: all of it by
 * default, or a partial amount in naira. The server enforces the limits.
 * Storage refunds come out of the provider's payout; transport refunds don't.
 */
export function RefundDialog({ paymentId, reference, storageKobo, logisticsKobo, disputeId, label = "Refund" }: { paymentId: string; reference: string; storageKobo: number; logisticsKobo: number; disputeId?: string; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [portion, setPortion] = React.useState<"storage" | "logistics">(storageKobo > 0 ? "storage" : "logistics");
  const refundableKobo = portion === "storage" ? storageKobo : logisticsKobo;
  const [amount, setAmount] = React.useState(koboToNairaString(refundableKobo));
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ status: string }>(`/api/admin/payments/${paymentId}/refund`, { body: { amount: amount.trim(), reason, portion, ...(disputeId ? { disputeId } : {}) } });
      toast.success(r.status === "processed" ? "Refund processed" : "Refund submitted to Paystack");
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Refund failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent title={`Refund ${reference}`} description="Refunds go back to the customer's original payment method.">
        <form onSubmit={submit} className="space-y-4">
          {storageKobo > 0 && logisticsKobo > 0 && (
            <fieldset className="space-y-1.5 text-sm">
              <legend className="mb-1 font-medium">What are you refunding?</legend>
              {(
                [
                  ["storage", `Storage (up to ${formatNaira(storageKobo)}): reduces the provider's payout`],
                  ["logistics", `Transport (up to ${formatNaira(logisticsKobo)}): STORESPACE's charge only`],
                ] as const
              ).map(([value, text]) => (
                <label key={value} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="refund-portion"
                    className="accent-primary"
                    checked={portion === value}
                    onChange={() => {
                      setPortion(value);
                      setAmount(koboToNairaString(value === "storage" ? storageKobo : logisticsKobo));
                    }}
                  />
                  {text}
                </label>
              ))}
            </fieldset>
          )}
          <p className="text-xs text-muted-foreground">Up to {formatNaira(refundableKobo)} can be refunded here.</p>
          <Field label="Amount (₦)" htmlFor="refund-amount" required>
            <Input id="refund-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Reason" htmlFor="refund-reason" hint="Recorded in the audit log." required>
            <Textarea id="refund-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" loading={busy} disabled={reason.trim().length < 3 || !amount.trim()}>
              Refund
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
