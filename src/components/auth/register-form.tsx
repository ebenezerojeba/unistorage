"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Package, Warehouse } from "lucide-react";
import { api, applyFieldErrors } from "@/lib/api-client";
import { registerSchema, type RegisterInput } from "@/modules/auth/schemas";
import { Button } from "@/components/ui/button";
import { Checkbox, Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";

export function RegisterForm({ defaultRole }: { defaultRole: "customer" | "provider" }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const { register, handleSubmit, formState, setValue, setError: setFieldError, control } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { role: defaultRole, marketingOptIn: false },
  });
  const role = useWatch({ control, name: "role" });

  const onSubmit = handleSubmit(async (values) => {
    setError(undefined);
    try {
      const res = await api<{ redirectTo: string }>("/api/auth/register", { body: values });
      toast.success("Account created");
      router.push(res.redirectTo);
      router.refresh();
    } catch (err) {
      if (!applyFieldErrors(err, setFieldError)) setError(err instanceof Error ? err.message : "Could not create account");
    }
  });

  const e = formState.errors;
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">I want to</legend>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { value: "customer", label: "Store my belongings", icon: Package },
              { value: "provider", label: "Offer storage space", icon: Warehouse },
            ] as const
          ).map((opt) => (
            <label
              key={opt.value}
              className={cn(
                "flex cursor-pointer flex-col items-center gap-2 rounded-lg border p-3 text-center text-sm has-focus-visible:outline-2 has-focus-visible:outline-ring",
                role === opt.value ? "border-primary bg-secondary text-primary" : "hover:bg-muted",
              )}
            >
              <input type="radio" className="sr-only" value={opt.value} checked={role === opt.value} onChange={() => setValue("role", opt.value)} />
              <opt.icon className="size-5" aria-hidden />
              {opt.label}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label={role === "provider" ? "Your full name (contact person)" : "Full name"} htmlFor="name" error={e.name?.message} required>
        <Input id="name" autoComplete="name" aria-invalid={!!e.name} {...register("name")} />
      </Field>
      <Field label="Email" htmlFor="email" error={e.email?.message} required>
        <Input id="email" type="email" autoComplete="email" aria-invalid={!!e.email} {...register("email")} />
      </Field>
      <Field label="Phone number" htmlFor="phone" error={e.phone?.message} hint="e.g. 08031234567" required>
        <Input id="phone" type="tel" autoComplete="tel" inputMode="tel" aria-invalid={!!e.phone} {...register("phone")} />
      </Field>
      <Field label="Password" htmlFor="password" error={e.password?.message} hint="At least 10 characters with upper and lower case letters and a number" required>
        <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!e.password} {...register("password")} />
      </Field>
      <div className="space-y-2">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox className="mt-0.5" {...register("acceptTerms")} />
          <span>
            I agree to the{" "}
            <Link href="/terms" className="text-primary underline" target="_blank">
              terms of service
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="text-primary underline" target="_blank">
              privacy policy
            </Link>
            , including how STORESPACE processes my personal data under the Nigeria Data Protection Act.
          </span>
        </label>
        {e.acceptTerms && <p className="text-xs text-destructive">{e.acceptTerms.message}</p>}
        <label className="flex items-start gap-2 text-sm text-muted-foreground">
          <Checkbox className="mt-0.5" {...register("marketingOptIn")} />
          Send me occasional offers and updates (optional)
        </label>
      </div>
      <Button type="submit" className="w-full" loading={formState.isSubmitting}>
        Create account
      </Button>
    </form>
  );
}
