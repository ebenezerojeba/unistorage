"use client";

import * as React from "react";
import { NOTE_REQUIRED, PROVIDER_TRANSITIONS, type InventoryStatus } from "@/modules/inventory/constants";
import { humanize } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useApiForm } from "./use-api-form";

const LABELS: Partial<Record<InventoryStatus, string>> = {
  in_storage: "Put away in storage",
  damaged: "Report damage",
  missing: "Report missing",
};

/** Provider: the status changes allowed from the item's current status (the server checks again). */
export function ItemStatusDialog({ recordId, name, status }: { recordId: string; name: string; status: InventoryStatus }) {
  const options = PROVIDER_TRANSITIONS[status];
  const [open, setOpen] = React.useState(false);
  const [to, setTo] = React.useState<InventoryStatus | "">(options[0] ?? "");
  const [note, setNote] = React.useState("");
  const [slot, setSlot] = React.useState("");
  const form = useApiForm({ endpoint: `/api/provider/inventory/${recordId}/status`, success: "Item updated", onDone: () => setOpen(false) });
  if (options.length === 0) return null;
  const needsNote = !!to && NOTE_REQUIRED.includes(to);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setTo(options[0]!);
          setNote("");
          setSlot("");
          form.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          Update
        </Button>
      </DialogTrigger>
      <DialogContent title={`Update ${name}`} description={`Currently: ${humanize(status).toLowerCase()}. Damage and missing reports go to the customer and to STORESPACE.`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.submit({ status: to, note, storageSlot: slot });
          }}
          className="space-y-4"
        >
          <Field label="New status" htmlFor="st-to" required>
            <Select id="st-to" value={to} onChange={(e) => setTo(e.target.value as InventoryStatus)}>
              {options.map((o) => (
                <option key={o} value={o}>
                  {LABELS[o] ?? humanize(o)}
                </option>
              ))}
            </Select>
          </Field>
          {to === "in_storage" && (
            <Field label="Storage slot" htmlFor="st-slot" hint="Shelf or bay">
              <Input id="st-slot" value={slot} onChange={(e) => setSlot(e.target.value)} maxLength={80} />
            </Field>
          )}
          <Field label={needsNote ? "What happened?" : "Note (optional)"} htmlFor="st-note" required={needsNote} error={form.errors.note}>
            <Textarea id="st-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} aria-invalid={!!form.errors.note} />
          </Field>
          {form.problem && <Alert tone="error">{form.problem}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant={needsNote ? "destructive" : "default"} loading={form.busy} disabled={!to || (needsNote && note.trim().length < 5)}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
