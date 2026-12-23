"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";

export function DisputeMessageForm({ disputeId }: { disputeId: string }) {
  const [body, setBody] = React.useState("");
  const form = useApiForm({ endpoint: `/api/disputes/${disputeId}/messages`, success: "Reply sent", onDone: () => setBody("") });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void form.submit({ body });
      }}
      noValidate
      className="space-y-2"
    >
      <Field label="Reply" htmlFor="dp-reply" error={form.errors.body ?? (form.problem && !form.errors.body ? form.problem : undefined)}>
        <Textarea id="dp-reply" rows={3} value={body} maxLength={3000} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <Button type="submit" size="sm" loading={form.busy} disabled={body.trim().length < 2}>
        Send
      </Button>
    </form>
  );
}
