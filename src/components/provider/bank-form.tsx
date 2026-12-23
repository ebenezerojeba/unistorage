"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { api, applyFieldErrors } from "@/lib/api-client";
import { bankDetailsSchema } from "@/modules/provider/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

type In = z.input<typeof bankDetailsSchema>;

export function BankDetailsForm({ current }: { current?: { bankName: string; accountName: string; accountNumberLast4: string } }) {
  const router = useRouter();
  const [editing, setEditing] = useState(!current);
  const { register, handleSubmit, formState, setError, reset } = useForm<In>({ resolver: zodResolver(bankDetailsSchema), defaultValues: { bankName: current?.bankName ?? "", accountName: current?.accountName ?? "" } });
  const e = formState.errors;

  if (!editing && current) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
        <div>
          <p className="font-medium">{current.bankName}</p>
          <p className="text-muted-foreground">
            {current.accountName} · •••• {current.accountNumberLast4}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          Change
        </Button>
      </div>
    );
  }

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api("/api/provider/bank", { method: "PUT", body: values });
      toast.success("Bank details saved");
      reset({ bankName: values.bankName, accountName: values.accountName, accountNumber: "" });
      setEditing(false);
      router.refresh();
    } catch (err) {
      if (!applyFieldErrors(err, setError)) toast.error(err instanceof Error ? err.message : "Could not save");
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-3">
      <Field label="Bank" htmlFor="bankName" error={e.bankName?.message} required>
        <Input id="bankName" placeholder="e.g. GTBank" {...register("bankName")} />
      </Field>
      <Field label="Account name" htmlFor="accountName" error={e.accountName?.message} required>
        <Input id="accountName" {...register("accountName")} />
      </Field>
      <Field label="Account number" htmlFor="accountNumber" error={e.accountNumber?.message} required>
        <Input id="accountNumber" inputMode="numeric" maxLength={10} autoComplete="off" {...register("accountNumber")} />
      </Field>
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" loading={formState.isSubmitting}>
          Save bank details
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
