import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn, humanize } from "@/lib/utils";

export const badgeVariants = cva("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", {
  variants: {
    tone: {
      neutral: "bg-muted text-muted-foreground ring-border",
      success: "bg-emerald-50 text-emerald-800 ring-emerald-200",
      warning: "bg-amber-50 text-amber-800 ring-amber-200",
      danger: "bg-red-50 text-red-800 ring-red-200",
      info: "bg-blue-50 text-blue-800 ring-blue-200",
      brand: "bg-secondary text-secondary-foreground ring-emerald-200",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ className, tone, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

type Tone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;
/** One mapping for every status in the system, so colours mean the same thing everywhere. */
const STATUS_TONES: Record<string, Tone> = {
  approved: "success", active: "success", success: "success", paid: "success", completed: "success", confirmed: "success",
  in_storage: "success", received: "info", resolved: "success", delivered: "success", processed: "success",
  pending: "warning", pending_review: "warning", pending_payment: "warning", requested: "warning", expected: "info",
  awaiting_payment: "warning", collection_requested: "warning", investigating: "warning", past_due: "warning",
  pending_authorization: "warning", processing: "info", published: "success", hidden: "neutral", assigned: "info", in_transit: "info", scheduled: "info", open: "warning",
  draft: "neutral", archived: "neutral", released: "neutral", returned: "neutral", expired: "neutral", cancelled: "neutral",
  abandoned: "neutral", inactive: "neutral", unpaid: "neutral",
  rejected: "danger", suspended: "danger", failed: "danger", damaged: "danger", missing: "danger", disputed: "danger",
  refunded: "neutral", partially_refunded: "info",
  sending: "info", initiating: "info", otp: "warning", reversed: "danger", blocked: "danger", not_found: "neutral",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge tone={STATUS_TONES[status] ?? "neutral"} className={className}>
      {humanize(status)}
    </Badge>
  );
}
