"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Textarea, Label } from "@/components/ui/input";

/**
 * A button that calls an API endpoint, optionally after a confirmation
 * dialog (with an optional reason field), then refreshes server data.
 */
export function ActionButton({
  endpoint,
  method = "POST",
  body,
  confirm,
  reason,
  successMessage = "Done",
  redirectTo,
  children,
  ...buttonProps
}: Omit<ButtonProps, "onClick"> & {
  endpoint: string;
  method?: string;
  body?: Record<string, unknown>;
  confirm?: { title: string; description?: string; confirmLabel?: string };
  reason?: { label: string; required?: boolean };
  successMessage?: string;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [text, setText] = React.useState("");

  async function run() {
    setBusy(true);
    try {
      await api(endpoint, { method, body: { ...body, ...(reason ? { reason: text } : {}) } });
      toast.success(successMessage);
      setOpen(false);
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  if (!confirm && !reason) {
    return (
      <Button {...buttonProps} loading={busy} onClick={run}>
        {children}
      </Button>
    );
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button {...buttonProps}>{children}</Button>
      </DialogTrigger>
      <DialogContent title={confirm?.title ?? "Are you sure?"} description={confirm?.description}>
        {reason && (
          <div className="mb-4 space-y-1.5">
            <Label htmlFor="action-reason">{reason.label}</Label>
            <Textarea id="action-reason" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} />
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button variant={buttonProps.variant === "destructive" ? "destructive" : "default"} loading={busy} disabled={reason?.required && text.trim().length < 3} onClick={run}>
            {confirm?.confirmLabel ?? "Confirm"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
