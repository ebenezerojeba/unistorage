"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { api, applyFieldErrors } from "@/lib/api-client";
import { locationSchema } from "@/modules/storage/schemas";
import { DAY_NAMES, NIGERIAN_STATES, SECURITY_FEATURES } from "@/modules/storage/constants";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

// MapLibre is browser-only and large: load the picker on demand.
const LocationPicker = dynamic(() => import("./location-picker").then((m) => m.LocationPicker), {
  ssr: false,
  loading: () => <div className="h-72 animate-shimmer rounded-2xl bg-[linear-gradient(90deg,#e9ece6_0%,#f1f3ee_50%,#e9ece6_100%)] bg-[length:200%_100%] sm:h-80" />,
});

type In = z.input<typeof locationSchema>;
type Out = z.output<typeof locationSchema>;

const DEFAULT_HOURS = DAY_NAMES.map((_, day) => ({ day, open: "08:00", close: "18:00", closed: day === 0 }));

export function LocationForm({ locationId, initial }: { locationId?: string; initial?: Partial<In> }) {
  const router = useRouter();
  const { register, handleSubmit, control, formState, setError, setValue } = useForm<In, unknown, Out>({
    resolver: zodResolver(locationSchema),
    defaultValues: {
      name: "",
      addressLine: "",
      area: "",
      city: "Lagos",
      state: "Lagos",
      landmark: "",
      nearbyUniversity: "",
      securityFeatures: [],
      isActive: true,
      ...initial,
      openingHours: initial?.openingHours?.length ? DEFAULT_HOURS.map((d) => initial.openingHours!.find((h) => h.day === d.day) ?? { ...d, closed: true }) : DEFAULT_HOURS,
    },
  });
  const { fields } = useFieldArray({ control, name: "openingHours" });
  const hours = useWatch({ control, name: "openingHours" });
  const lat = useWatch({ control, name: "latitude" });
  const lng = useWatch({ control, name: "longitude" });
  const pin = lat != null && lng != null && lat !== "" && lng !== "" ? { lat: Number(lat), lng: Number(lng) } : null;
  const e = formState.errors;

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (locationId) {
        await api(`/api/provider/locations/${locationId}`, { method: "PUT", body: values });
        toast.success("Location updated");
        router.refresh();
      } else {
        await api("/api/provider/locations", { body: values });
        toast.success("Location added");
        router.push("/provider/locations");
        router.refresh();
      }
    } catch (err) {
      if (!applyFieldErrors(err, setError)) toast.error(err instanceof Error ? err.message : "Could not save");
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8">
      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Location name" htmlFor="name" error={e.name?.message} hint="e.g. Akoka Storage Room" required>
          <Input id="name" {...register("name")} />
        </Field>
        <Field label="Area / neighbourhood" htmlFor="area" error={e.area?.message} hint="Used in search, e.g. Yaba, Lekki Phase 1" required>
          <Input id="area" {...register("area")} />
        </Field>
        <Field label="Street address" htmlFor="addressLine" error={e.addressLine?.message} className="sm:col-span-2" hint="Only shared with customers after they book." required>
          <Input id="addressLine" {...register("addressLine")} />
        </Field>
        <Field label="City" htmlFor="city" error={e.city?.message} required>
          <Input id="city" {...register("city")} />
        </Field>
        <Field label="State" htmlFor="state" error={e.state?.message} required>
          <Select id="state" {...register("state")}>
            {NIGERIAN_STATES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>
        <Field label="Landmark" htmlFor="landmark" error={e.landmark?.message}>
          <Input id="landmark" {...register("landmark")} />
        </Field>
        <Field label="Nearby university" htmlFor="nearbyUniversity" error={e.nearbyUniversity?.message} hint="e.g. UNILAG, LASU, Covenant University">
          <Input id="nearbyUniversity" {...register("nearbyUniversity")} />
        </Field>
      </section>

      <fieldset>
        <legend className="mb-1 font-medium">Map location</legend>
        <p className="mb-3 text-sm text-muted-foreground">Optional, but listings with a pin appear on the search map.</p>
        <LocationPicker
          value={pin}
          onChange={(v) => {
            setValue("latitude", v?.lat, { shouldDirty: true });
            setValue("longitude", v?.lng, { shouldDirty: true });
          }}
        />
      </fieldset>

      <fieldset>
        <legend className="mb-3 font-medium">Opening hours</legend>
        <p className="mb-3 text-sm text-muted-foreground">Customers can drop off and collect during these hours.</p>
        <div className="divide-y rounded-lg border">
          {fields.map((f, i) => (
            <div key={f.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              <span className="w-24 font-medium">{DAY_NAMES[f.day]}</span>
              <label className="flex items-center gap-2">
                <Checkbox {...register(`openingHours.${i}.closed`)} /> Closed
              </label>
              {!hours?.[i]?.closed && (
                <>
                  <Input type="time" aria-label={`${DAY_NAMES[f.day]} opening time`} className="w-32" {...register(`openingHours.${i}.open`)} />
                  <span>to</span>
                  <Input type="time" aria-label={`${DAY_NAMES[f.day]} closing time`} className="w-32" {...register(`openingHours.${i}.close`)} />
                </>
              )}
              {(e.openingHours?.[i]?.open || e.openingHours?.[i]?.close) && (
                <p className="w-full text-xs text-destructive">{e.openingHours?.[i]?.open?.message ?? e.openingHours?.[i]?.close?.message}</p>
              )}
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-3 font-medium">Security features</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {SECURITY_FEATURES.map((f) => (
            <label key={f} className="flex items-center gap-2 text-sm">
              <Checkbox value={f} {...register("securityFeatures")} /> {f}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex items-center gap-2 text-sm">
        <Checkbox {...register("isActive")} /> Location is active (listings here can be booked)
      </label>

      <Button type="submit" loading={formState.isSubmitting}>
        {locationId ? "Save changes" : "Add location"}
      </Button>
    </form>
  );
}
