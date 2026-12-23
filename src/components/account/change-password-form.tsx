"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { api, applyFieldErrors } from "@/lib/api-client";
import { changePasswordSchema } from "@/modules/auth/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

type In = z.input<typeof changePasswordSchema>;

export function ChangePasswordForm() {
  const { register, handleSubmit, formState, setError, reset } = useForm<In>({ resolver: zodResolver(changePasswordSchema), defaultValues: { currentPassword: "", newPassword: "" } });
  const e = formState.errors;

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api("/api/account/password", { body: values });
      toast.success("Password changed. Other devices have been signed out.");
      reset();
    } catch (err) {
      if (!applyFieldErrors(err, setError)) toast.error(err instanceof Error ? err.message : "Could not change password");
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <Field label="Current password" htmlFor="currentPassword" error={e.currentPassword?.message} required>
        <Input id="currentPassword" type="password" autoComplete="current-password" aria-invalid={!!e.currentPassword} {...register("currentPassword")} />
      </Field>
      <Field label="New password" htmlFor="newPassword" error={e.newPassword?.message} hint="At least 10 characters with upper and lower case letters and a number." required>
        <Input id="newPassword" type="password" autoComplete="new-password" aria-invalid={!!e.newPassword} {...register("newPassword")} />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" loading={formState.isSubmitting}>
          Change password
        </Button>
      </div>
    </form>
  );
}
