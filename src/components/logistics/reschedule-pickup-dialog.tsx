"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";

/** Customer: move the preferred pickup day, until a partner is booked. */
export function ReschedulePickupDialog({ jobId, current, min, max }: { jobId: string; current: string; min: string; max: string }) {
  const [open, setOpen] = React.useState(false);
  const [date, setDate] = React.useState(current);
  const form = useApiForm({ endpoint: `/api/logistics/${jobId}/reschedule`, success: "Pickup day updated", onDone: () => setOpen(false) });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          Change day
        </Button>
      </DialogTrigger>
      <DialogContent title="Change your pickup day" description="STORESPACE confirms the time when a logistics partner is booked.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.submit({ date });
          }}
          className="space-y-4"
        >
          <Field label="Preferred day" htmlFor="rs-date" error={form.errors.date} required>
            <Input id="rs-date" type="date" min={min} max={max} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          {form.problem && <Alert tone="error">{form.problem}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={form.busy}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
