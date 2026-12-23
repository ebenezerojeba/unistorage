"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";

export function DeletionRequestButton() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [password, setPassword] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<{ openBookings: number }>("/api/account/deletion", { body: { password, reason: reason || undefined } });
      toast.success(res.openBookings ? "Request received. We'll contact you about your open bookings first." : "Deletion request received");
      setOpen(false);
      setPassword("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit the request");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/5">
          Request account deletion
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Delete your account?"
        description="Our team will review your request. Belongings in storage must be collected first, and payment records are kept for as long as the law requires. You can cancel the request until it's processed."
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="del-password">Confirm your password</Label>
            <Input id="del-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="del-reason">Reason (optional)</Label>
            <Textarea id="del-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" loading={busy} disabled={!password}>
              Request deletion
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
