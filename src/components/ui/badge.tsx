import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn, humanize } from "@/lib/utils";

export const badgeVariants = cva("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", {
  variants: {
    tone: {
      neutral: "bg-muted text-muted-foreground ring-border",
      success: "bg-[#e7f3ec] text-[#0d5b37] ring-[#c4e2d0]",
      warning: "bg-[#fbf1e1] text-[#8a4b06] ring-[#f0d9b4]",
      danger: "bg-[#fbe9e7] text-[#9b1c13] ring-[#f3c9c4]",
      info: "bg-[#e9f0fb] text-[#1a4fa8] ring-[#c9daf5]",
      brand: "bg-secondary text-secondary-foreground ring-[#cfe0d4]",
      brass: "bg-[#f6eddf] text-[#7a5525] ring-[#e8d5b6]",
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
