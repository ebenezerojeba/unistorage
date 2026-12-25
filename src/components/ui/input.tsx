import * as React from "react";
import { cn } from "@/lib/utils";

const field =
  "w-full rounded-xl border border-input bg-card px-3.5 text-[0.94rem] text-foreground shadow-[0_1px_1px_rgb(27_31_28/0.03)] transition-[border-color,box-shadow] duration-200 placeholder:text-muted-foreground/65 hover:border-foreground/25 focus-visible:border-emerald focus-visible:shadow-[0_0_0_4px_rgb(31_122_85/0.14)] focus-visible:outline-none disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:shadow-[0_0_0_4px_rgb(180_35_24/0.12)]";

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(field, "h-11", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(field, "min-h-28 py-2.5 leading-relaxed", className)} {...props} />;
}

/** Native select: accessible, mobile-friendly, works without JS. */
export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(field, "ss-select h-11 cursor-pointer pr-10", className)} {...props}>
      {children}
    </select>
  );
}

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-sm font-medium leading-none text-foreground", className)} {...props} />;
}

export function Checkbox({ className, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  return <input type="checkbox" className={cn("size-4 cursor-pointer rounded border-input accent-primary", className)} {...props} />;
}
