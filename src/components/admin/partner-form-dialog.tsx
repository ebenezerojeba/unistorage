"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Checkbox, Input } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";

type Partner = { id: string; name: string; contactName?: string; phone: string; email?: string; coverageAreas: string[]; vehicleTypes: string[]; isActive: boolean };

/** Admin: add or edit a logistics partner. */
export function PartnerFormDialog({ partner }: { partner?: Partner }) {
  const [open, setOpen] = React.useState(false);
  const blank = () => ({
    name: partner?.name ?? "",
    contactName: partner?.contactName ?? "",
    phone: partner?.phone ?? "",
    email: partner?.email ?? "",
    coverageAreas: partner?.coverageAreas.join(", ") ?? "",
    vehicleTypes: partner?.vehicleTypes.join(", ") ?? "",
    isActive: partner?.isActive ?? true,
  });
  const [v, setV] = React.useState(blank);
  const form = useApiForm({
    endpoint: partner ? `/api/admin/logistics/partners/${partner.id}` : "/api/admin/logistics/partners",
    method: partner ? "PATCH" : "POST",
    success: partner ? "Partner updated" : "Partner added",
    onDone: () => setOpen(false),
  });
  const set = (k: Exclude<keyof ReturnType<typeof blank>, "isActive">) => (e: React.ChangeEvent<HTMLInputElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setV(blank());
          form.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant={partner ? "outline" : "default"}>
          {!partner && <Plus aria-hidden />}
          {partner ? "Edit" : "Add partner"}
        </Button>
      </DialogTrigger>
      <DialogContent title={partner ? `Edit ${partner.name}` : "Add a logistics partner"}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.submit(v);
          }}
          noValidate
          className="grid gap-4 sm:grid-cols-2"
        >
          <Field label="Company" htmlFor="pt-name" required error={form.errors.name} className="sm:col-span-2">
            <Input id="pt-name" value={v.name} onChange={set("name")} maxLength={140} />
          </Field>
          <Field label="Contact person" htmlFor="pt-contact" error={form.errors.contactName}>
            <Input id="pt-contact" value={v.contactName} onChange={set("contactName")} maxLength={120} />
          </Field>
          <Field label="Phone" htmlFor="pt-phone" required error={form.errors.phone} hint="Shared with customers and providers on assigned jobs">
            <Input id="pt-phone" type="tel" value={v.phone} onChange={set("phone")} />
          </Field>
          <Field label="Email" htmlFor="pt-email" error={form.errors.email} className="sm:col-span-2">
            <Input id="pt-email" type="email" value={v.email} onChange={set("email")} />
          </Field>
          <Field label="Areas covered" htmlFor="pt-areas" error={form.errors.coverageAreas} hint="Comma-separated, e.g. Yaba, Akoka, Surulere. Empty means anywhere." className="sm:col-span-2">
            <Input id="pt-areas" value={v.coverageAreas} onChange={set("coverageAreas")} />
          </Field>
          <Field label="Vehicles" htmlFor="pt-vehicles" error={form.errors.vehicleTypes} hint="e.g. Bike, Van, Truck" className="sm:col-span-2">
            <Input id="pt-vehicles" value={v.vehicleTypes} onChange={set("vehicleTypes")} />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox checked={v.isActive} onChange={(e) => setV((s) => ({ ...s, isActive: e.target.checked }))} /> Available for new jobs
          </label>
          {form.problem && (
            <Alert tone="error" className="sm:col-span-2">
              {form.problem}
            </Alert>
          )}
          <div className="flex justify-end gap-2 sm:col-span-2">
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
