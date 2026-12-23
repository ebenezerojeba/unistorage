"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";

type PartnerOption = { id: string; name: string; covers: boolean; areas: string };

/** Admin: book (or rebook) a partner for a pickup or return delivery. */
export function AssignLogisticsDialog({ jobId, partners, defaultDate, reassign }: { jobId: string; partners: PartnerOption[]; defaultDate: string; reassign?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [partnerId, setPartner] = React.useState(partners.find((p) => p.covers)?.id ?? "");
  const [date, setDate] = React.useState(defaultDate);
  const [time, setTime] = React.useState("10:00");
  const [note, setNote] = React.useState("");
  const form = useApiForm<{ warning?: string }>({
    endpoint: `/api/admin/logistics/${jobId}/assign`,
    success: reassign ? "Partner rebooked" : "Partner assigned",
    onDone: (r) => {
      if (r.warning) toast.warning(r.warning);
      setOpen(false);
    },
  });
  const chosen = partners.find((p) => p.id === partnerId);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={reassign ? "outline" : "default"}>
          {reassign ? "Reassign / reschedule" : "Assign partner"}
        </Button>
      </DialogTrigger>
      <DialogContent title={reassign ? "Reassign or reschedule" : "Assign a logistics partner"} description="The customer and the provider are told who is coming and when. For return deliveries a new hand-over code is issued.">
        {partners.length === 0 ? (
          <Alert tone="warning">Add an active logistics partner first.</Alert>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void form.submit({ partnerId, date, time, note });
            }}
            className="space-y-4"
          >
            <Field label="Partner" htmlFor="as-partner" required error={form.errors.partnerId} hint={chosen && !chosen.covers ? `Doesn't list this area (covers ${chosen.areas})` : undefined}>
              <Select id="as-partner" value={partnerId} onChange={(e) => setPartner(e.target.value)}>
                <option value="">Choose…</option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.covers ? "" : " (outside coverage)"}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date" htmlFor="as-date" required error={form.errors.date}>
                <Input id="as-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Time (Lagos)" htmlFor="as-time" required error={form.errors.time}>
                <Input id="as-time" type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} />
              </Field>
            </div>
            <Field label="Note (internal)" htmlFor="as-note">
              <Textarea id="as-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </Field>
            {form.problem && <Alert tone="error">{form.problem}</Alert>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={form.busy} disabled={!partnerId}>
                {reassign ? "Save" : "Assign"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
