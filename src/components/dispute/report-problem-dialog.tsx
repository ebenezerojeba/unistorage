"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";
import { DISPUTE_CATEGORIES, DISPUTE_CATEGORY_LABELS, type DisputeCategory } from "@/modules/dispute/constants";

type Item = { id: string; name: string; inventoryRef: string };

/** Report a problem with a booking. Opens a dispute that STORESPACE handles; the other party can reply. */
export function ReportProblemDialog({ endpoint, items, detailBase }: { endpoint: string; items: Item[]; detailBase: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const blank = { category: "" as DisputeCategory | "", subject: "", description: "", items: [] as string[] };
  const [v, setV] = React.useState(blank);
  const form = useApiForm<{ id: string }>({ endpoint, success: "Problem reported", onDone: (d) => router.push(`${detailBase}/${d.id}`) });
  const toggle = (id: string) => setV((s) => ({ ...s, items: s.items.includes(id) ? s.items.filter((x) => x !== id) : [...s.items, id] }));
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setV(blank);
          form.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <TriangleAlert aria-hidden /> Report a problem
        </Button>
      </DialogTrigger>
      <DialogContent title="Report a problem" description="STORESPACE reviews every report. The other side of the booking can see it and reply.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.submit(v);
          }}
          noValidate
          className="space-y-4"
        >
          {form.problem && !Object.keys(form.errors).length && <Alert tone="error">{form.problem}</Alert>}
          <Field label="What's it about?" htmlFor="dp-cat" error={form.errors.category} required>
            <Select id="dp-cat" value={v.category} onChange={(e) => setV((s) => ({ ...s, category: e.target.value as DisputeCategory }))}>
              <option value="">Choose…</option>
              {DISPUTE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {DISPUTE_CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Short title" htmlFor="dp-subject" error={form.errors.subject} required>
            <Input id="dp-subject" value={v.subject} maxLength={160} onChange={(e) => setV((s) => ({ ...s, subject: e.target.value }))} />
          </Field>
          <Field label="What happened?" htmlFor="dp-desc" error={form.errors.description} hint="Include dates and what you'd like to happen." required>
            <Textarea id="dp-desc" rows={5} value={v.description} maxLength={5000} onChange={(e) => setV((s) => ({ ...s, description: e.target.value }))} />
          </Field>
          {items.length > 0 && (
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-sm font-medium">Items involved (optional)</legend>
              {items.map((i) => (
                <label key={i.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={v.items.includes(i.id)} onChange={() => toggle(i.id)} />
                  {i.name} <span className="font-mono text-xs text-muted-foreground">{i.inventoryRef}</span>
                </label>
              ))}
              {form.errors.items && <p className="text-xs text-destructive">{form.errors.items}</p>}
            </fieldset>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={form.busy}>
              Send report
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
