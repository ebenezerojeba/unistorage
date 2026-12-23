"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { api, applyFieldErrors } from "@/lib/api-client";
import { listingSchema } from "@/modules/storage/schemas";
import { CATEGORY_LABELS, STORAGE_CATEGORIES } from "@/modules/storage/constants";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/feedback";

type In = z.input<typeof listingSchema>;
type Out = z.output<typeof listingSchema>;

export function ListingForm({
  listingId,
  initial,
  locations,
  isPublished,
  hasPlans,
  aiAvailable,
}: {
  listingId?: string;
  initial?: Partial<In>;
  locations: { id: string; name: string; area: string }[];
  isPublished?: boolean;
  hasPlans?: boolean;
  aiAvailable?: boolean;
}) {
  const router = useRouter();
  const [drafting, setDrafting] = React.useState(false);
  const { register, handleSubmit, formState, setError, control, setValue } = useForm<In, unknown, Out>({
    resolver: zodResolver(listingSchema),
    defaultValues: { location: locations[0]?.id ?? "", title: "", description: "", categories: [], pricingModel: "item", features: [], rules: "", pickupAvailable: false, ...initial },
  });
  const model = useWatch({ control, name: "pricingModel" });
  const e = formState.errors;

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (listingId) {
        const res = await api<{ status: string }>(`/api/provider/listings/${listingId}`, { method: "PUT", body: values });
        toast.success(isPublished && res.status === "pending_review" ? "Saved: sent back for review" : "Listing saved");
        router.refresh();
      } else {
        const res = await api<{ listing: { id: string } }>("/api/provider/listings", { body: values });
        toast.success("Draft created. Now add photos and pricing.");
        router.push(`/provider/listings/${res.listing.id}`);
      }
    } catch (err) {
      if (!applyFieldErrors(err, setError)) toast.error(err instanceof Error ? err.message : "Could not save");
    }
  });

  async function draftDescription() {
    if (!listingId) return;
    setDrafting(true);
    try {
      const res = await api<{ description: string; notice: string }>(`/api/provider/listings/${listingId}/ai-description`, { body: {} });
      setValue("description", res.description, { shouldDirty: true, shouldValidate: true });
      toast.success("Draft added. Edit it, then save.", { description: res.notice });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't draft a description");
    } finally {
      setDrafting(false);
    }
  }

  if (locations.length === 0) return <Alert tone="warning">Add a storage location before creating a listing.</Alert>;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {isPublished && <Alert tone="info">This listing is live. Changing the title, description, rules or location sends it back for review.</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" htmlFor="title" error={e.title?.message} className="sm:col-span-2" hint="e.g. Secure suitcase storage 5 mins from UNILAG" required>
          <Input id="title" {...register("title")} />
        </Field>
        <Field label="Location" htmlFor="location" error={e.location?.message} required>
          <Select id="location" {...register("location")}>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.area})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Pricing model" htmlFor="pricingModel" error={e.pricingModel?.message} hint={hasPlans ? "Remove pricing units to change this." : undefined} required>
          <Select id="pricingModel" disabled={hasPlans} {...register("pricingModel")}>
            <option value="item">Item-based: price per bag, box or item</option>
            <option value="space">Space-based: price per room, bay or area</option>
          </Select>
        </Field>
        {model === "space" && (
          <>
            <Field label="Space type" htmlFor="spaceType" error={e.spaceType?.message} required>
              <Select id="spaceType" {...register("spaceType")}>
                <option value="">Select…</option>
                <option value="private">Private (only this customer’s items)</option>
                <option value="shared">Shared (items from several customers)</option>
              </Select>
            </Field>
            <Field label="Total area (m²)" htmlFor="totalAreaSqm" error={e.totalAreaSqm?.message}>
              <Input id="totalAreaSqm" type="number" step="0.1" min="0" {...register("totalAreaSqm")} />
            </Field>
          </>
        )}
        <Field label="Description" htmlFor="description" error={e.description?.message} className="sm:col-span-2" required>
          <Textarea id="description" rows={5} {...register("description")} />
          {listingId && aiAvailable && (
            <Button type="button" variant="outline" size="sm" className="mt-2" loading={drafting} onClick={draftDescription}>
              <Sparkles className="size-4" aria-hidden /> Draft with AI from saved details
            </Button>
          )}
        </Field>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">What can be stored? *</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {STORAGE_CATEGORIES.map((c) => (
            <label key={c} className="flex items-center gap-2 text-sm">
              <Checkbox value={c} {...register("categories")} /> {CATEGORY_LABELS[c]}
            </label>
          ))}
        </div>
        {e.categories && <p className="mt-1 text-xs text-destructive">{e.categories.message}</p>}
      </fieldset>
      <Field label="House rules" htmlFor="rules" error={e.rules?.message} hint="e.g. No perishables, flammables or illegal items.">
        <Textarea id="rules" {...register("rules")} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox {...register("pickupAvailable")} /> Accept platform-arranged pickup &amp; return delivery
      </label>
      <Button type="submit" loading={formState.isSubmitting}>
        {listingId ? "Save listing" : "Create draft"}
      </Button>
    </form>
  );
}
