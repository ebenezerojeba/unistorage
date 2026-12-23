"use client";

import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { api, applyFieldErrors } from "@/lib/api-client";
import { providerProfileSchema } from "@/modules/provider/schemas";
import { NIGERIAN_STATES } from "@/modules/storage/constants";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

type In = z.input<typeof providerProfileSchema>;
type Out = z.output<typeof providerProfileSchema>;

export function ProviderProfileForm({ initial, defaultPhone, defaultName }: { initial?: Partial<Record<keyof In, unknown>>; defaultPhone?: string; defaultName: string }) {
  const router = useRouter();
  const { register, handleSubmit, formState, setError, control } = useForm<In, unknown, Out>({
    resolver: zodResolver(providerProfileSchema),
    defaultValues: {
      providerType: (initial?.providerType as In["providerType"]) ?? "individual",
      displayName: (initial?.displayName as string) ?? defaultName,
      businessName: (initial?.businessName as string) ?? "",
      cacNumber: (initial?.cacNumber as string) ?? "",
      bio: (initial?.bio as string) ?? "",
      phone: (initial?.phone as string) ?? defaultPhone ?? "",
      address: (initial?.address as string) ?? "",
      city: (initial?.city as string) ?? "Lagos",
      state: (initial?.state as string) ?? "Lagos",
    },
  });
  const type = useWatch({ control, name: "providerType" });
  const e = formState.errors;

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api("/api/provider/profile", { method: "PUT", body: values });
      toast.success("Profile saved");
      router.refresh();
    } catch (err) {
      if (!applyFieldErrors(err, setError)) toast.error(err instanceof Error ? err.message : "Could not save");
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <Field label="Provider type" htmlFor="providerType" className="sm:col-span-2" hint="Changing this after approval requires re-verification.">
        <Select id="providerType" {...register("providerType")}>
          <option value="individual">Individual (e.g. spare room, garage)</option>
          <option value="business">Registered business (warehouse, storage company)</option>
        </Select>
      </Field>
      <Field label="Display name" htmlFor="displayName" error={e.displayName?.message} required>
        <Input id="displayName" aria-invalid={!!e.displayName} {...register("displayName")} />
      </Field>
      <Field label="Contact phone" htmlFor="phone" error={e.phone?.message} required>
        <Input id="phone" type="tel" aria-invalid={!!e.phone} {...register("phone")} />
      </Field>
      {type === "business" && (
        <>
          <Field label="Registered business name" htmlFor="businessName" error={e.businessName?.message} required>
            <Input id="businessName" aria-invalid={!!e.businessName} {...register("businessName")} />
          </Field>
          <Field label="CAC registration number" htmlFor="cacNumber" error={e.cacNumber?.message} hint="e.g. RC1234567 or BN1234567" required>
            <Input id="cacNumber" aria-invalid={!!e.cacNumber} {...register("cacNumber")} />
          </Field>
        </>
      )}
      <Field label="Address" htmlFor="address" error={e.address?.message} className="sm:col-span-2" required>
        <Input id="address" aria-invalid={!!e.address} {...register("address")} />
      </Field>
      <Field label="City" htmlFor="city" error={e.city?.message} required>
        <Input id="city" aria-invalid={!!e.city} {...register("city")} />
      </Field>
      <Field label="State" htmlFor="state" error={e.state?.message} required>
        <Select id="state" {...register("state")}>
          {NIGERIAN_STATES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </Select>
      </Field>
      <Field label="About you" htmlFor="bio" error={e.bio?.message} className="sm:col-span-2" hint="Tell customers why their belongings are safe with you.">
        <Textarea id="bio" {...register("bio")} />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" loading={formState.isSubmitting}>
          Save profile
        </Button>
      </div>
    </form>
  );
}
