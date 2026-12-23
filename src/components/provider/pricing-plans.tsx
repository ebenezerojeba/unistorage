"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Pencil, Plus, Tag } from "lucide-react";
import type { z } from "zod";
import { api, applyFieldErrors } from "@/lib/api-client";
import { pricingPlanSchema } from "@/modules/storage/schemas";
import { CATEGORY_LABELS, STORAGE_CATEGORIES } from "@/modules/storage/constants";
import { formatNaira, koboToNairaString } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";

export type PlanView = {
  _id: string;
  name: string;
  category: (typeof STORAGE_CATEGORIES)[number];
  description?: string;
  kind: "item" | "space";
  maxDimensionsCm?: { length?: number; width?: number; height?: number };
  maxWeightKg?: number;
  areaSqm?: number;
  volumeCbm?: number;
  spaceType?: "shared" | "private";
  totalUnits: number;
  dailyPriceKobo?: number | null;
  weeklyPriceKobo?: number | null;
  monthlyPriceKobo?: number | null;
  isActive: boolean;
};

type In = z.input<typeof pricingPlanSchema>;
type Out = z.output<typeof pricingPlanSchema>;

export function PricingPlans({ listingId, kind, plans, disabled }: { listingId: string; kind: "item" | "space"; plans: PlanView[]; disabled?: boolean }) {
  return (
    <div className="space-y-3">
      {plans.length === 0 ? (
        <EmptyState
          icon={Tag}
          title="No pricing units yet"
          description={kind === "item" ? "Add item types you accept, e.g. 'Large suitcase' or 'Medium carton'." : "Add the spaces you rent out, e.g. 'Private 2m × 2m bay'."}
        />
      ) : (
        <ul className="divide-y rounded-lg border">
          {plans.map((p) => (
            <li key={p._id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {p.name} {!p.isActive && <Badge className="ml-1">Inactive</Badge>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {CATEGORY_LABELS[p.category]} · {p.totalUnits} unit{p.totalUnits === 1 ? "" : "s"}
                  {p.kind === "space" && p.areaSqm ? ` · ${p.areaSqm} m²` : ""}
                  {p.kind === "space" && p.spaceType ? ` · ${p.spaceType}` : ""}
                  {p.kind === "item" && p.maxWeightKg ? ` · max ${p.maxWeightKg}kg` : ""}
                </p>
              </div>
              <div className="flex gap-3 text-xs tabular-nums">
                {p.dailyPriceKobo != null && <span>{formatNaira(p.dailyPriceKobo)}/day</span>}
                {p.weeklyPriceKobo != null && <span>{formatNaira(p.weeklyPriceKobo)}/wk</span>}
                {p.monthlyPriceKobo != null && <span>{formatNaira(p.monthlyPriceKobo)}/mo</span>}
              </div>
              {!disabled && <PlanDialog listingId={listingId} kind={kind} plan={p} />}
            </li>
          ))}
        </ul>
      )}
      {!disabled && <PlanDialog listingId={listingId} kind={kind} />}
    </div>
  );
}

function PlanDialog({ listingId, kind, plan }: { listingId: string; kind: "item" | "space"; plan?: PlanView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const naira = (k?: number | null) => (k == null ? "" : koboToNairaString(k));
  const { register, handleSubmit, formState, setError, reset, getValues } = useForm<In, unknown, Out>({
    resolver: zodResolver(pricingPlanSchema),
    defaultValues: {
      name: plan?.name ?? "",
      category: plan?.category ?? "bags_suitcases",
      description: plan?.description ?? "",
      maxLengthCm: plan?.maxDimensionsCm?.length,
      maxWidthCm: plan?.maxDimensionsCm?.width,
      maxHeightCm: plan?.maxDimensionsCm?.height,
      maxWeightKg: plan?.maxWeightKg,
      areaSqm: plan?.areaSqm,
      volumeCbm: plan?.volumeCbm,
      spaceType: plan?.spaceType,
      totalUnits: plan?.totalUnits ?? 1,
      dailyPrice: naira(plan?.dailyPriceKobo),
      weeklyPrice: naira(plan?.weeklyPriceKobo),
      monthlyPrice: naira(plan?.monthlyPriceKobo),
      isActive: plan?.isActive ?? true,
    },
  });
  const e = formState.errors;
  // Empty number inputs should be "not set", not 0.
  const num = { setValueAs: (v: string) => (v === "" || v == null ? undefined : Number(v)) };

  // Validate on the client, but send the raw input: prices go as naira strings and the server converts to integer kobo.
  const onSubmit = handleSubmit(async () => {
    const body = getValues();
    try {
      if (plan) await api(`/api/provider/plans/${plan._id}`, { method: "PUT", body });
      else await api(`/api/provider/listings/${listingId}/plans`, { body });
      toast.success(plan ? "Pricing updated (applies to new bookings)" : "Pricing unit added");
      setOpen(false);
      if (!plan) reset();
      router.refresh();
    } catch (err) {
      if (!applyFieldErrors(err, setError)) toast.error(err instanceof Error ? err.message : "Could not save");
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {plan ? (
          <Button variant="ghost" size="icon" aria-label={`Edit ${plan.name}`}>
            <Pencil />
          </Button>
        ) : (
          <Button variant="outline">
            <Plus aria-hidden /> Add pricing unit
          </Button>
        )}
      </DialogTrigger>
      <DialogContent title={plan ? `Edit ${plan.name}` : "Add pricing unit"} description="Prices are in naira. Set at least one of daily, weekly or monthly. Changes apply to new bookings only.">
        <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="p-name" error={e.name?.message} className="sm:col-span-2" required>
            <Input id="p-name" placeholder={kind === "item" ? "e.g. Large suitcase" : "e.g. Private 2m × 2m bay"} {...register("name")} />
          </Field>
          <Field label="Category" htmlFor="p-category" error={e.category?.message} required>
            <Select id="p-category" {...register("category")}>
              {STORAGE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={kind === "item" ? "Quantity you can accept" : "Number of such spaces"} htmlFor="p-units" error={e.totalUnits?.message} required>
            <Input id="p-units" type="number" min={1} step={1} {...register("totalUnits", num)} />
          </Field>
          {kind === "item" ? (
            <>
              <Field label="Max length (cm)" htmlFor="p-l" error={e.maxLengthCm?.message}>
                <Input id="p-l" type="number" min={0} {...register("maxLengthCm", num)} />
              </Field>
              <Field label="Max width (cm)" htmlFor="p-w" error={e.maxWidthCm?.message}>
                <Input id="p-w" type="number" min={0} {...register("maxWidthCm", num)} />
              </Field>
              <Field label="Max height (cm)" htmlFor="p-h" error={e.maxHeightCm?.message}>
                <Input id="p-h" type="number" min={0} {...register("maxHeightCm", num)} />
              </Field>
              <Field label="Max weight (kg)" htmlFor="p-kg" error={e.maxWeightKg?.message}>
                <Input id="p-kg" type="number" min={0} {...register("maxWeightKg", num)} />
              </Field>
            </>
          ) : (
            <>
              <Field label="Area (m²)" htmlFor="p-area" error={e.areaSqm?.message}>
                <Input id="p-area" type="number" min={0} step="0.1" {...register("areaSqm", num)} />
              </Field>
              <Field label="Volume (m³)" htmlFor="p-vol" error={e.volumeCbm?.message}>
                <Input id="p-vol" type="number" min={0} step="0.1" {...register("volumeCbm", num)} />
              </Field>
              <Field label="Shared or private" htmlFor="p-st" error={e.spaceType?.message}>
                <Select id="p-st" {...register("spaceType", { setValueAs: (v) => v || undefined })}>
                  <option value="">Same as listing</option>
                  <option value="private">Private</option>
                  <option value="shared">Shared</option>
                </Select>
              </Field>
            </>
          )}
          <Field label="Daily price (₦)" htmlFor="p-d" error={e.dailyPrice?.message}>
            <Input id="p-d" inputMode="decimal" {...register("dailyPrice")} />
          </Field>
          <Field label="Weekly price (₦)" htmlFor="p-wk" error={e.weeklyPrice?.message}>
            <Input id="p-wk" inputMode="decimal" {...register("weeklyPrice")} />
          </Field>
          <Field label="Monthly price (₦)" htmlFor="p-m" error={e.monthlyPrice?.message}>
            <Input id="p-m" inputMode="decimal" {...register("monthlyPrice")} />
          </Field>
          <Field label="Description" htmlFor="p-desc" error={e.description?.message} className="sm:col-span-2">
            <Textarea id="p-desc" rows={2} {...register("description")} />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox {...register("isActive")} /> Available for new bookings
          </label>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={formState.isSubmitting}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
