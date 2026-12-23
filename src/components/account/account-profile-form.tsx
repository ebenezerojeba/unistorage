"use client";

import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { api, applyFieldErrors } from "@/lib/api-client";
import { updateProfileSchema } from "@/modules/auth/schemas";
import { Button } from "@/components/ui/button";
import { Checkbox, Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

type In = z.input<typeof updateProfileSchema>;

export function AccountProfileForm({ initial, email }: { initial: In; email: string }) {
  const router = useRouter();
  const { register, handleSubmit, formState, setError, reset } = useForm<In>({ resolver: zodResolver(updateProfileSchema), defaultValues: initial });
  const e = formState.errors;

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api("/api/account/profile", { method: "PUT", body: values });
      toast.success("Profile updated");
      reset(values);
      router.refresh();
    } catch (err) {
      if (!applyFieldErrors(err, setError)) toast.error(err instanceof Error ? err.message : "Could not save");
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <Field label="Full name" htmlFor="name" error={e.name?.message} required>
        <Input id="name" autoComplete="name" aria-invalid={!!e.name} {...register("name")} />
      </Field>
      <Field label="Phone number" htmlFor="phone" error={e.phone?.message} required>
        <Input id="phone" type="tel" autoComplete="tel" aria-invalid={!!e.phone} {...register("phone")} />
      </Field>
      <Field label="Email address" htmlFor="email" hint="Contact support to change your email address.">
        <Input id="email" value={email} disabled readOnly />
      </Field>
      <label className="flex items-start gap-2 self-center text-sm sm:col-span-2">
        <Checkbox className="mt-0.5" {...register("marketingOptIn")} />
        <span>Send me occasional offers and news from STORESPACE. You can change this at any time.</span>
      </label>
      <div className="sm:col-span-2">
        <Button type="submit" loading={formState.isSubmitting} disabled={!formState.isDirty}>
          Save changes
        </Button>
      </div>
    </form>
  );
}
