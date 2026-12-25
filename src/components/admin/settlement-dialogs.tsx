"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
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
export function MarkPaidDialog({ settlementId, amount, manual }: { settlementId: string; amount: string; manual?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [ref, setRef] = React.useState("");
  const form = useApiForm({ endpoint: `/api/admin/settlements/${settlementId}/paid`, success: "Marked as paid", onDone: () => setOpen(false) });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={manual ? "outline" : "default"}>
          {manual ? "Paid another way" : "Mark as paid"}
        </Button>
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

type PayoutOutcome = { status: string; transferStatus: string; message?: string };

function outcomeToast(r: PayoutOutcome) {
  if (r.status === "paid") toast.success("Paystack confirmed the payout");
  else if (r.transferStatus === "otp") toast.info("Enter the OTP Paystack sent to finish the transfer");
  else if (r.status === "sending") toast.info(r.message ?? "Paystack is processing the transfer. The status updates automatically.");
  else toast.error(r.message ?? "The payout didn't go through");
}

/** Send an approved settlement through Paystack, after a confirmation that names the amount and account. */
export function SendPayoutDialog({ settlementId, amount, account }: { settlementId: string; amount: string; account: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string>();
  async function send() {
    setBusy(true);
    setProblem(undefined);
    try {
      outcomeToast(await api<PayoutOutcome>(`/api/admin/settlements/${settlementId}/send`, { method: "POST" }));
      setOpen(false);
      router.refresh();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Something went wrong");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => (setOpen(o), setProblem(undefined))}>
      <DialogTrigger asChild>
        <Button size="sm">Send via Paystack</Button>
      </DialogTrigger>
      <DialogContent title={`Send ${amount}?`} description={`Paystack transfers ${amount} from your Paystack balance to ${account}. This can't be undone from STORESPACE.`}>
        <div className="space-y-4">
          {problem && <Alert tone="error">{problem}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" loading={busy} onClick={send}>
              Send {amount}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Finish a transfer that Paystack is holding for an OTP, or ask for a new OTP. */
export function PayoutOtpDialog({ settlementId }: { settlementId: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [otp, setOtp] = React.useState("");
  const [busy, setBusy] = React.useState<"finish" | "resend">();
  const [problem, setProblem] = React.useState<string>();
  async function run(kind: "finish" | "resend") {
    setBusy(kind);
    setProblem(undefined);
    try {
      if (kind === "resend") {
        await api(`/api/admin/settlements/${settlementId}/otp`, { method: "PUT" });
        toast.success("Paystack is sending a new OTP");
      } else {
        outcomeToast(await api<PayoutOutcome>(`/api/admin/settlements/${settlementId}/otp`, { method: "POST", body: { otp } }));
        setOpen(false);
        setOtp("");
      }
      router.refresh();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">Enter OTP</Button>
      </DialogTrigger>
      <DialogContent title="Finish the transfer" description="Paystack sent a one-time code to the phone or email of your Paystack business owner.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("finish");
          }}
          noValidate
          className="space-y-4"
        >
          {problem && <Alert tone="error">{problem}</Alert>}
          <Field label="OTP" htmlFor="payout-otp" required>
            <Input id="payout-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} />
          </Field>
          <div className="flex flex-wrap justify-between gap-2">
            <Button type="button" variant="ghost" loading={busy === "resend"} onClick={() => void run("resend")}>
              Send a new code
            </Button>
            <Button type="submit" loading={busy === "finish"} disabled={otp.length < 4}>
              Finish transfer
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
