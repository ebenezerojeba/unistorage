"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";

/** Draft a settlement from the payments shown in the preview. */
export function CreateSettlementForm({ providerId, periodEnd }: { providerId: string; periodEnd?: string }) {
  const router = useRouter();
  const [notes, setNotes] = React.useState("");
  const form = useApiForm<{ id: string }>({ endpoint: "/api/admin/settlements", success: "Settlement drafted", onDone: (d) => router.push(`/admin/settlements/${d.id}`) });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void form.submit({ providerId, periodEnd, notes });
      }}
      className="space-y-3"
    >
      {form.problem && <Alert tone="error">{form.problem}</Alert>}
      <Field label="Notes (optional)" htmlFor="st-notes" hint="Shown to other administrators, not the provider.">
        <Textarea id="st-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
      </Field>
      <Button type="submit" loading={form.busy}>
        Draft settlement
      </Button>
    </form>
  );
}

/** Record the bank transfer reference once the payout has been sent. */
export function MarkPaidDialog({ settlementId, amount }: { settlementId: string; amount: string }) {
  const [open, setOpen] = React.useState(false);
  const [ref, setRef] = React.useState("");
  const form = useApiForm({ endpoint: `/api/admin/settlements/${settlementId}/paid`, success: "Marked as paid", onDone: () => setOpen(false) });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">Mark as paid</Button>
      </DialogTrigger>
      <DialogContent title="Mark as paid" description={`Only do this after the ${amount} transfer has gone out from the bank.`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.submit({ payoutReference: ref });
          }}
          noValidate
          className="space-y-4"
        >
          {form.problem && !form.errors.payoutReference && <Alert tone="error">{form.problem}</Alert>}
          <Field label="Bank transfer reference" htmlFor="st-ref" error={form.errors.payoutReference} required>
            <Input id="st-ref" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={form.busy}>
              Confirm payout
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
