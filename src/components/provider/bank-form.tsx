"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { api, applyFieldErrors } from "@/lib/api-client";
import { bankDetailsSchema } from "@/modules/provider/schemas";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";

type In = z.input<typeof bankDetailsSchema>;
type Bank = { name: string; code: string };
type Current = { bankName: string; accountName: string; accountNumberLast4: string; verified?: boolean };

/**
 * Payout bank account. When Paystack is set up, the provider picks their bank
 * and enters the number; the account holder's name comes back from the bank,
 * which is what makes automatic payouts possible. Otherwise they type it all.
 */
export function BankDetailsForm({ current }: { current?: Current }) {
  const router = useRouter();
  const [editing, setEditing] = useState(!current);
  // undefined: loading; null: Paystack isn't configured, so type the details.
  const [banks, setBanks] = useState<Bank[] | null | undefined>(undefined);
  const [listError, setListError] = useState(false);
  const { register, handleSubmit, formState, setError, reset } = useForm<In>({ resolver: zodResolver(bankDetailsSchema), defaultValues: { bankName: "", bankCode: "", accountName: "", accountNumber: "" } });
  const e = formState.errors;

  useEffect(() => {
    if (!editing || banks !== undefined) return;
    let live = true;
    api<{ banks: Bank[] | null }>("/api/banks")
      .then((r) => live && setBanks(r.banks))
      .catch(() => {
        if (!live) return;
        setListError(true);
        setBanks(null);
      });
    return () => {
      live = false;
    };
  }, [editing, banks]);

  if (!editing && current) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
          <div>
            <p className="flex flex-wrap items-center gap-2 font-medium">
              {current.bankName}
              {current.verified ? <Badge tone="success">Confirmed with the bank</Badge> : <Badge tone="warning">Not confirmed</Badge>}
            </p>
            <p className="text-muted-foreground">
              {current.accountName} · •••• {current.accountNumberLast4}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            Change
          </Button>
        </div>
        {!current.verified && <p className="text-sm text-muted-foreground">Choose your bank from the list and save again so we can confirm the account. Confirmed accounts are paid automatically; others are paid by hand, which takes longer.</p>}
      </div>
    );
  }

  const fromList = !!banks && banks.length > 0;
  const onSubmit = handleSubmit(async (values) => {
    try {
      const body = fromList ? { bankCode: values.bankCode, accountNumber: values.accountNumber } : { bankName: values.bankName, accountName: values.accountName, accountNumber: values.accountNumber };
      const saved = await api<{ accountName?: string; verified?: boolean }>("/api/provider/bank", { method: "PUT", body });
      toast.success(saved.verified && saved.accountName ? `Saved: the bank has this account as ${saved.accountName}` : "Bank details saved");
      reset({ bankName: "", bankCode: "", accountName: "", accountNumber: "" });
      setEditing(false);
      router.refresh();
    } catch (err) {
      if (!applyFieldErrors(err, setError)) toast.error(err instanceof Error ? err.message : "Could not save");
    }
  });

  if (banks === undefined) return <p className="text-sm text-muted-foreground">Loading banks…</p>;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {listError && <Alert tone="warning">We couldn&apos;t load the bank list, so enter your details by hand. Payouts to this account will be made manually until you save it from the list.</Alert>}
      <div className="grid gap-4 sm:grid-cols-3">
        {fromList ? (
          <Field label="Bank" htmlFor="bankCode" error={e.bankCode?.message} required>
            <Select id="bankCode" {...register("bankCode")} defaultValue="">
              <option value="" disabled>
                Choose your bank
              </option>
              {banks!.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <>
            <Field label="Bank" htmlFor="bankName" error={e.bankName?.message} required>
              <Input id="bankName" placeholder="e.g. GTBank" {...register("bankName")} />
            </Field>
            <Field label="Account name" htmlFor="accountName" error={e.accountName?.message} required>
              <Input id="accountName" {...register("accountName")} />
            </Field>
          </>
        )}
        <Field label="Account number" htmlFor="accountNumber" error={e.accountNumber?.message} required hint={fromList ? "We check it with your bank and show the name on the account." : undefined}>
          <Input id="accountNumber" inputMode="numeric" maxLength={10} autoComplete="off" {...register("accountNumber")} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={formState.isSubmitting}>
          {fromList ? "Check and save" : "Save bank details"}
        </Button>
        {current && (
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
