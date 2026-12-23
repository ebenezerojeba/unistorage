"use client";

import * as React from "react";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { useApiForm } from "@/components/inventory/use-api-form";
import { cn } from "@/lib/utils";

/** Star rating + optional comment. Published straight away; admins can hide abusive reviews. */
export function ReviewForm({ bookingId }: { bookingId: string }) {
  const [rating, setRating] = React.useState(0);
  const [comment, setComment] = React.useState("");
  const form = useApiForm({ endpoint: `/api/bookings/${bookingId}/review`, success: "Thanks for your review" });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void form.submit({ rating, comment });
      }}
      noValidate
      className="space-y-3"
    >
      {form.problem && <Alert tone="error">{form.problem}</Alert>}
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Your rating</legend>
        <div className="flex gap-1" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} className="rounded p-0.5 focus-visible:outline-2 focus-visible:outline-primary">
              <Star className={cn("size-6", n <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground")} aria-hidden />
            </button>
          ))}
        </div>
      </fieldset>
      <Field label="Comment (optional)" htmlFor="rv-comment" hint="Shown on the listing with your first name.">
        <Textarea id="rv-comment" rows={3} value={comment} maxLength={2000} onChange={(e) => setComment(e.target.value)} />
      </Field>
      <Button type="submit" size="sm" loading={form.busy} disabled={rating === 0}>
        Post review
      </Button>
    </form>
  );
}
