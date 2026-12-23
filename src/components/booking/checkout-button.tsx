"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CreditCard } from "lucide-react";
import { api } from "@/lib/api-client";
import { Button, type ButtonProps } from "@/components/ui/button";

/** Asks the server for a Paystack checkout link, then goes there. */
export function CheckoutButton({ endpoint, children, ...props }: Omit<ButtonProps, "onClick"> & { endpoint: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  async function go() {
    setBusy(true);
    try {
      const res = await api<{ authorizationUrl?: string; alreadyPaid?: boolean }>(endpoint, { method: "POST" });
      if (res.authorizationUrl) {
        window.location.assign(res.authorizationUrl);
        return;
      }
      if (res.alreadyPaid) toast.success("Good news: this has already been paid.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't start the payment");
    }
    setBusy(false);
  }
  return (
    <Button {...props} loading={busy} onClick={go}>
      <CreditCard aria-hidden /> {children}
    </Button>
  );
}
