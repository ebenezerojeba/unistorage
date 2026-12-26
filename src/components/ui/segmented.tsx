"use client";

import * as React from "react";
import { motion } from "motion/react";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * A small set of mutually exclusive choices (e.g. Days / Weeks / Months), built on native
 * radio inputs so it keeps keyboard arrows and screen-reader semantics. The selected pill
 * slides between options.
 */
export function Segmented<T extends string>({
  name, value, onChange, options, label, className,
}: {
  name: string;
  value: T | undefined;
  onChange: (v: T) => void;
  options: { value: T; label: string; disabled?: boolean }[];
  label: string;
  className?: string;
}) {
  const id = React.useId();
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="sr-only">{label}</legend>
      <div className="relative flex rounded-full border border-border bg-muted/70 p-1">
        {options.map((o) => {
          const checked = o.value === value;
          return (
            <label
              key={o.value}
              className={cn(
                "relative flex h-9 flex-1 cursor-pointer select-none items-center justify-center rounded-full px-3 text-sm font-semibold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                checked ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                o.disabled && "cursor-not-allowed opacity-40",
              )}
            >
              <input type="radio" className="sr-only" name={name} value={o.value} checked={checked} disabled={o.disabled} onChange={() => onChange(o.value)} />
              {checked && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-full bg-primary shadow-sm" transition={spring.snappy} />}
              <span className="relative">{o.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
