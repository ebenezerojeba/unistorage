"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { CATEGORY_LABELS, STORAGE_CATEGORIES, type StorageCategory } from "@/modules/storage/constants";
import { ITEM_CONDITIONS } from "@/modules/inventory/constants";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useApiForm } from "./use-api-form";

export type BookedUnit = { id: string; name: string; kind: "item" | "space"; quantity: number };
export type ItemPrefill = { expectedId?: string; name?: string; category?: string; quantity?: number; description?: string; bookingItem?: string };

const CONDITION_HINT: Record<string, string> = {
  new: "Unused, in original packaging",
  good: "Normal use, no visible damage",
  fair: "Scuffs or light wear",
  poor: "Heavy wear: describe it",
  damaged: "Broken or damaged: describe it",
};

/**
 * Customer "add an item I'm bringing" (mode=declare) or provider check-in
 * (mode=checkin). The server enforces the booked quantity and every rule;
 * this form only collects the fields.
 */
export function ItemFormDialog({
  mode,
  endpoint,
  units,
  prefill,
  label,
  ...buttonProps
}: Omit<ButtonProps, "onClick"> & { mode: "declare" | "checkin"; endpoint: string; units: BookedUnit[]; prefill?: ItemPrefill; label: string }) {
  const [open, setOpen] = React.useState(false);
  const checkin = mode === "checkin";
  const blank = React.useCallback(
    () => ({
      name: prefill?.name ?? "",
      category: prefill?.category ?? "",
      quantity: String(prefill?.quantity ?? 1),
      bookingItem: prefill?.bookingItem ?? (units.length === 1 ? units[0]!.id : ""),
      description: prefill?.description ?? "",
      condition: "",
      conditionNotes: "",
      storageSlot: "",
      length: "",
      width: "",
      height: "",
      weightKg: "",
    }),
    [prefill, units],
  );
  const [v, setV] = React.useState(blank);
  const form = useApiForm({ endpoint, success: checkin ? "Item checked in" : "Item added", onDone: () => setOpen(false) });
  const set = (k: keyof ReturnType<typeof blank>) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const err = (k: string) => form.errors[k];

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setV(blank());
      form.reset();
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body: Record<string, unknown> = {
      name: v.name,
      category: v.category,
      quantity: v.quantity,
      bookingItem: v.bookingItem,
      description: v.description,
    };
    if (checkin) {
      Object.assign(body, {
        expectedId: prefill?.expectedId,
        condition: v.condition,
        conditionNotes: v.conditionNotes,
        storageSlot: v.storageSlot,
        dimensionsCm: { length: v.length, width: v.width, height: v.height },
        weightKg: v.weightKg,
      });
    }
    await form.submit(body);
  }

  const needsNotes = ["poor", "damaged"].includes(v.condition);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" {...buttonProps}>
          {!prefill?.expectedId && <Plus aria-hidden />}
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={checkin ? (prefill?.expectedId ? `Check in: ${prefill.name}` : "Check in an item") : "Add an item you're bringing"}
        description={
          checkin
            ? "Record what arrived and its condition. The customer sees this record, and the condition can't be changed later."
            : "This helps the provider check your things in quickly. You can remove it until it's checked in."
        }
        className="max-w-xl"
      >
        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Item" htmlFor="it-name" required error={err("name")} className="sm:col-span-2">
              <Input id="it-name" value={v.name} onChange={set("name")} maxLength={140} placeholder="e.g. Black suitcase, carton of books" aria-invalid={!!err("name")} />
            </Field>
            <Field label="Category" htmlFor="it-cat" required error={err("category")}>
              <Select id="it-cat" value={v.category} onChange={set("category")} aria-invalid={!!err("category")}>
                <option value="">Choose…</option>
                {STORAGE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c as StorageCategory]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Quantity" htmlFor="it-qty" required error={err("quantity")} hint="Group identical items, e.g. 3 cartons">
              <Input id="it-qty" type="number" inputMode="numeric" min={1} max={500} value={v.quantity} onChange={set("quantity")} aria-invalid={!!err("quantity")} />
            </Field>
            {units.length > 1 && (
              <Field label="Booked unit" htmlFor="it-unit" required error={err("bookingItem")} className="sm:col-span-2">
                <Select id="it-unit" value={v.bookingItem} onChange={set("bookingItem")} aria-invalid={!!err("bookingItem")}>
                  <option value="">Choose…</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} {u.kind === "item" ? `(${u.quantity} booked)` : "(space)"}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Description" htmlFor="it-desc" error={err("description")} hint="Colour, brand, contents: anything that identifies it" className="sm:col-span-2">
              <Textarea id="it-desc" rows={2} value={v.description} onChange={set("description")} maxLength={1000} />
            </Field>
          </div>

          {checkin && (
            <fieldset className="grid gap-4 border-t pt-4 sm:grid-cols-2">
              <legend className="sr-only">Condition and storage</legend>
              <Field label="Condition on arrival" htmlFor="it-cond" required error={err("condition")} hint={CONDITION_HINT[v.condition]}>
                <Select id="it-cond" value={v.condition} onChange={set("condition")} aria-invalid={!!err("condition")}>
                  <option value="">Choose…</option>
                  {ITEM_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {c[0]!.toUpperCase() + c.slice(1)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Storage slot" htmlFor="it-slot" error={err("storageSlot")} hint="Shelf or bay. Leave empty to put it away later.">
                <Input id="it-slot" value={v.storageSlot} onChange={set("storageSlot")} maxLength={80} placeholder="e.g. Rack B, shelf 2" />
              </Field>
              <Field label="Condition notes" htmlFor="it-cnotes" required={needsNotes} error={err("conditionNotes")} className="sm:col-span-2">
                <Textarea id="it-cnotes" rows={2} value={v.conditionNotes} onChange={set("conditionNotes")} maxLength={1000} aria-invalid={!!err("conditionNotes")} placeholder="e.g. Scratch on the front, one wheel missing" />
              </Field>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <p className="col-span-3 text-sm font-medium">Size in cm (optional)</p>
                {(["length", "width", "height"] as const).map((d) => (
                  <Field key={d} label={d[0]!.toUpperCase() + d.slice(1)} htmlFor={`it-${d}`} error={err(`dimensionsCm.${d}`)}>
                    <Input id={`it-${d}`} type="number" inputMode="decimal" min={0} value={v[d]} onChange={set(d)} />
                  </Field>
                ))}
              </div>
              <Field label="Weight in kg (optional)" htmlFor="it-weight" error={err("weightKg")}>
                <Input id="it-weight" type="number" inputMode="decimal" min={0} value={v.weightKg} onChange={set("weightKg")} />
              </Field>
            </fieldset>
          )}

          {form.problem && <Alert tone="error">{form.problem}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={form.busy}>
              {checkin ? "Check in" : "Add item"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
