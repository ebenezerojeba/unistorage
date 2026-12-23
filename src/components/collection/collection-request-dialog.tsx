"use client";

import * as React from "react";
import { PackageOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Checkbox, Input, Textarea } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";

type Item = { id: string; name: string; quantity: number; inventoryRef: string; status: string };
type Address = { line: string; area: string; city: string; state: string; contactPhone: string };

/** Customer: choose items to collect, who's collecting and (optionally) when. */
export function CollectionRequestDialog({
  bookingId,
  items,
  defaultCollector,
  hours,
  delivery,
}: {
  bookingId: string;
  items: Item[];
  defaultCollector: string;
  hours: string;
  /** Present when the booking paid for a return delivery that hasn't been used. */
  delivery?: { address?: Address; minDate: string };
}) {
  const [method, setMethod] = React.useState<"in_person" | "return_delivery">("in_person");
  const [addr, setAddr] = React.useState<Address>(delivery?.address ?? { line: "", area: "", city: "Lagos", state: "Lagos", contactPhone: "" });
  const setA = (k: keyof Address) => (e: React.ChangeEvent<HTMLInputElement>) => setAddr((a) => ({ ...a, [k]: e.target.value }));
  const byDelivery = method === "return_delivery";
  const [open, setOpen] = React.useState(false);
  const [chosen, setChosen] = React.useState<string[]>([]);
  const [collectorName, setCollector] = React.useState(defaultCollector);
  const [date, setDate] = React.useState("");
  const [time, setTime] = React.useState("");
  const [note, setNote] = React.useState("");
  const form = useApiForm({ endpoint: `/api/bookings/${bookingId}/collections`, success: "Collection requested. The provider will confirm it.", onDone: () => setOpen(false) });
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setChosen(items.map((i) => i.id));
          form.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <PackageOpen aria-hidden /> Request collection
        </Button>
      </DialogTrigger>
      <DialogContent title="Collect your belongings" description="The provider approves the request, then you get a one-time code to show when you're handed your items.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.submit({ items: chosen, method, collectorName, date, time, customerNote: note, ...(byDelivery ? { deliveryAddress: addr } : {}) });
          }}
          noValidate
          className="space-y-4"
        >
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Items</legend>
            {items.map((i) => (
              <label key={i.id} className="flex items-center gap-2 text-sm">
                <Checkbox checked={chosen.includes(i.id)} onChange={() => toggle(i.id)} />
                <span>
                  {i.quantity > 1 ? `${i.quantity} × ` : ""}
                  {i.name} <span className="font-mono text-xs text-muted-foreground">{i.inventoryRef}</span>
                  {i.status === "damaged" && <span className="text-xs text-destructive"> (reported damaged)</span>}
                </span>
              </label>
            ))}
            {form.errors.items && <p className="text-xs text-destructive">{form.errors.items}</p>}
          </fieldset>
          {delivery && (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">How do you want them back?</legend>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="col-method" className="accent-primary" checked={!byDelivery} onChange={() => setMethod("in_person")} /> I&apos;ll collect them (or send someone)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="col-method" className="accent-primary" checked={byDelivery} onChange={() => setMethod("return_delivery")} /> Deliver them to me (already paid for)
              </label>
            </fieldset>
          )}
          <Field
            label={byDelivery ? "Who will receive them?" : "Who is collecting?"}
            htmlFor="col-name"
            required
            error={form.errors.collectorName}
            hint={byDelivery ? undefined : "They'll need the code and an ID with this name."}
          >
            <Input id="col-name" value={collectorName} onChange={(e) => setCollector(e.target.value)} maxLength={160} />
          </Field>
          {byDelivery ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Delivery address" htmlFor="da-line" required error={form.errors["deliveryAddress.line"] ?? form.errors.deliveryAddress} className="sm:col-span-2">
                <Input id="da-line" autoComplete="street-address" value={addr.line} onChange={setA("line")} />
              </Field>
              <Field label="Area" htmlFor="da-area" required error={form.errors["deliveryAddress.area"]}>
                <Input id="da-area" value={addr.area} onChange={setA("area")} />
              </Field>
              <Field label="City" htmlFor="da-city" required error={form.errors["deliveryAddress.city"]}>
                <Input id="da-city" value={addr.city} onChange={setA("city")} />
              </Field>
              <Field label="State" htmlFor="da-state" required error={form.errors["deliveryAddress.state"]}>
                <Input id="da-state" value={addr.state} onChange={setA("state")} />
              </Field>
              <Field label="Phone on the day" htmlFor="da-phone" required error={form.errors["deliveryAddress.contactPhone"]}>
                <Input id="da-phone" type="tel" value={addr.contactPhone} onChange={setA("contactPhone")} />
              </Field>
              <Field label="Preferred day" htmlFor="col-date" required error={form.errors.date}>
                <Input id="col-date" type="date" min={delivery?.minDate} value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <p className="text-xs text-muted-foreground sm:col-span-2">STORESPACE books a logistics partner and confirms the time. Your address isn&apos;t shared with the storage provider.</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date (optional)" htmlFor="col-date" error={form.errors.date}>
                <Input id="col-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Time (optional)" htmlFor="col-time" error={form.errors.time}>
                <Input id="col-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} step={900} />
              </Field>
              <p className="text-xs text-muted-foreground sm:col-span-2">Leave both empty to come any time during opening hours ({hours}). Times are Lagos time.</p>
            </div>
          )}
          <Field label="Note for the provider (optional)" htmlFor="col-note">
            <Textarea id="col-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </Field>
          {form.problem && <Alert tone="error">{form.problem}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={form.busy} disabled={chosen.length === 0}>
              Request collection
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
