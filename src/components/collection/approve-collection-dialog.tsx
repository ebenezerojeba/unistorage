"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";

/** Provider: approve, optionally fixing a time. Approving sends the customer their one-time code. */
export function ApproveCollectionDialog({ requestId, preferred }: { requestId: string; preferred?: string }) {
  const [open, setOpen] = React.useState(false);
  const [date, setDate] = React.useState("");
  const [time, setTime] = React.useState("");
  const form = useApiForm({ endpoint: `/api/provider/collections/${requestId}/approve`, success: "Approved. The customer has their code.", onDone: () => setOpen(false) });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">Approve</Button>
      </DialogTrigger>
      <DialogContent title="Approve collection" description="The customer gets a one-time code and QR code. You'll need it to release the items.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.submit({ date, time });
          }}
          className="space-y-4"
        >
          <p className="text-sm">{preferred ? `The customer asked for ${preferred}. Leave the fields empty to accept it.` : "The customer will come during your opening hours. Set a time only if you've agreed one."}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" htmlFor="ap-date" error={form.errors.date}>
              <Input id="ap-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Time (Lagos)" htmlFor="ap-time" error={form.errors.time}>
              <Input id="ap-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} step={900} />
            </Field>
          </div>
          {form.problem && <Alert tone="error">{form.problem}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={form.busy}>
              Approve
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
