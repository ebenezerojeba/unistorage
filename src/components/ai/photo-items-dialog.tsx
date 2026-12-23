"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, Sparkles, Trash2, X } from "lucide-react";
import { api } from "@/lib/api-client";
import { CATEGORY_LABELS, STORAGE_CATEGORIES } from "@/modules/storage/constants";
import { MAX_RECOGNITION_PHOTOS } from "@/modules/ai/constants";
import type { BookedUnit } from "@/components/inventory/item-form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, Input, Label, Select, Textarea } from "@/components/ui/input";

type Draft = { key: number; name: string; category: string; quantity: string; description: string; bookingItem: string; confidence?: "low" | "medium" | "high" };
type Recognized = { items: { name: string; category: string; quantity: number; description: string | null; confidence: "low" | "medium" | "high" }[]; notes: string | null };

const MAX_EDGE = 1280;

/** Shrink a photo in the browser: smaller uploads (Vercel's body limit) and fewer vision tokens. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    if (blob) return blob;
  } catch {
    // Formats the browser can't decode fall through; the server checks the real type.
  }
  return file;
}

let keySeq = 0;

/**
 * Customer: photograph belongings, get an AI draft list, check and edit it,
 * then save. Photos are not stored. Saving requires ticking the confirmation.
 */
export function PhotoItemsDialog({ bookingId, units }: { bookingId: string; units: BookedUnit[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [photos, setPhotos] = React.useState<{ blob: Blob; url: string }[]>([]);
  const [drafts, setDrafts] = React.useState<Draft[] | null>(null);
  const [notes, setNotes] = React.useState<string | null>(null);
  const [confirmed, setConfirmed] = React.useState(false);
  const [busy, setBusy] = React.useState<"describe" | "save" | null>(null);
  const [problem, setProblem] = React.useState<string>();
  const defaultUnit = units.length === 1 ? units[0]!.id : "";

  function reset() {
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    setDrafts(null);
    setNotes(null);
    setConfirmed(false);
    setProblem(undefined);
  }

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const room = MAX_RECOGNITION_PHOTOS - photos.length;
    const picked = Array.from(list).slice(0, room);
    const shrunk = await Promise.all(picked.map(shrink));
    setPhotos((p) => [...p, ...shrunk.map((blob) => ({ blob, url: URL.createObjectURL(blob) }))]);
    setDrafts(null);
  }

  async function describe() {
    setBusy("describe");
    setProblem(undefined);
    try {
      const fd = new FormData();
      photos.forEach((p, i) => fd.append("photos", p.blob, `photo-${i + 1}.jpg`));
      const res = await api<Recognized>(`/api/bookings/${bookingId}/inventory/recognize`, { formData: fd });
      setDrafts(res.items.map((i) => ({ key: ++keySeq, name: i.name, category: i.category, quantity: String(i.quantity), description: i.description ?? "", bookingItem: defaultUnit, confidence: i.confidence })));
      setNotes(res.notes);
      setConfirmed(false);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Couldn't describe the photos");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!drafts?.length) return;
    setBusy("save");
    setProblem(undefined);
    try {
      await api(`/api/bookings/${bookingId}/inventory/bulk`, {
        body: {
          aiAssisted: true,
          confirmed,
          items: drafts.map((d) => ({ name: d.name, category: d.category, quantity: d.quantity, description: d.description, bookingItem: d.bookingItem })),
        },
      });
      toast.success(`${drafts.length} item${drafts.length === 1 ? "" : "s"} added`);
      setOpen(false);
      reset();
      router.refresh();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Couldn't save the items");
    } finally {
      setBusy(null);
    }
  }

  const update = (key: number, patch: Partial<Draft>) => {
    setDrafts((ds) => ds?.map((d) => (d.key === key ? { ...d, ...patch } : d)) ?? null);
    setConfirmed(false); // any edit needs a fresh confirmation
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Sparkles className="size-4" aria-hidden /> Describe from photos
        </Button>
      </DialogTrigger>
      <DialogContent title="Describe items from photos" description="AI drafts a list from up to 3 photos. Check and edit it before saving. Photos aren't kept." className="max-w-2xl">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {photos.map((p, i) => (
              <div key={p.url} className="relative size-20 overflow-hidden rounded-md border">
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
                <img src={p.url} alt={`Photo ${i + 1}`} className="size-full object-cover" />
                <button
                  type="button"
                  className="absolute right-0.5 top-0.5 rounded-full bg-background/90 p-0.5"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() => {
                    URL.revokeObjectURL(p.url);
                    setPhotos((ps) => ps.filter((x) => x.url !== p.url));
                    setDrafts(null);
                  }}
                >
                  <X className="size-3" aria-hidden />
                </button>
              </div>
            ))}
            {photos.length < MAX_RECOGNITION_PHOTOS && (
              <label className="flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs text-muted-foreground hover:bg-muted">
                <Camera className="size-5" aria-hidden />
                Add photo
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => void addFiles(e.target.files).then(() => (e.target.value = ""))} />
              </label>
            )}
          </div>
          {drafts === null && (
            <Button type="button" onClick={describe} loading={busy === "describe"} disabled={photos.length === 0}>
              <Sparkles className="size-4" aria-hidden /> Describe items
            </Button>
          )}
          {busy === "describe" && <p className="text-sm text-muted-foreground" role="status">Looking at your photos… this can take up to 20 seconds.</p>}
          {problem && <Alert tone="error">{problem}</Alert>}

          {drafts && drafts.length === 0 && <Alert tone="info">No storable items were recognised. Try a clearer photo, or add items yourself with &ldquo;Add an item&rdquo;.</Alert>}
          {drafts && drafts.length > 0 && (
            <div className="space-y-3">
              {notes && <Alert tone="info">{notes}</Alert>}
              <ul className="space-y-3">
                {drafts.map((d, idx) => (
                  <li key={d.key} className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge tone="info">AI estimate</Badge>
                        {d.confidence === "low" && <Badge tone="warning">unsure: check this one</Badge>}
                      </div>
                      <Button type="button" variant="ghost" size="sm" aria-label={`Remove item ${idx + 1}`} onClick={() => setDrafts((ds) => ds?.filter((x) => x.key !== d.key) ?? null)}>
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_5rem]">
                      <div className="space-y-1">
                        <Label htmlFor={`pi-name-${d.key}`}>Item</Label>
                        <Input id={`pi-name-${d.key}`} value={d.name} maxLength={140} onChange={(e) => update(d.key, { name: e.target.value })} />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`pi-cat-${d.key}`}>Category</Label>
                        <Select id={`pi-cat-${d.key}`} value={d.category} onChange={(e) => update(d.key, { category: e.target.value })}>
                          {STORAGE_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {CATEGORY_LABELS[c]}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`pi-qty-${d.key}`}>Qty</Label>
                        <Input id={`pi-qty-${d.key}`} inputMode="numeric" value={d.quantity} onChange={(e) => update(d.key, { quantity: e.target.value })} />
                      </div>
                    </div>
                    {units.length > 1 && (
                      <div className="space-y-1">
                        <Label htmlFor={`pi-unit-${d.key}`}>Goes into</Label>
                        <Select id={`pi-unit-${d.key}`} value={d.bookingItem} onChange={(e) => update(d.key, { bookingItem: e.target.value })}>
                          <option value="">Choose a booked unit</option>
                          {units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                              {u.kind === "item" ? ` (${u.quantity} booked)` : ""}
                            </option>
                          ))}
                        </Select>
                      </div>
                    )}
                    <div className="space-y-1">
                      <Label htmlFor={`pi-desc-${d.key}`}>Details</Label>
                      <Textarea id={`pi-desc-${d.key}`} rows={2} maxLength={1000} value={d.description} onChange={(e) => update(d.key, { description: e.target.value })} className="min-h-0" />
                    </div>
                  </li>
                ))}
              </ul>
              <label className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-sm">
                <Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
                <span>I&apos;ve checked every item, count and description, and they match what I&apos;m bringing. Sizes are estimates; the provider records the real condition at check-in.</span>
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={save} loading={busy === "save"} disabled={!confirmed}>
                  Save {drafts.length} item{drafts.length === 1 ? "" : "s"}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setDrafts(null)}>
                  Start again
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
