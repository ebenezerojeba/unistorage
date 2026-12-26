import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";

export function StatCard({ label, value, hint, icon: Icon }: { label: string; value: string | number; hint?: string; icon?: LucideIcon }) {
  return (
    <Card className="group relative min-w-0 overflow-hidden p-4 sm:p-5 transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-lift">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[0.8rem] font-medium leading-snug text-muted-foreground sm:text-sm">{label}</p>
        {Icon && (
          <span className="hidden size-9 shrink-0 sm:grid place-items-center rounded-xl bg-secondary text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
            <Icon className="size-4" aria-hidden />
          </span>
        )}
      </div>
      <p className="tnum mt-3 font-display text-[1.4rem] font-bold sm:text-[1.75rem] leading-none tracking-tight">{value}</p>
      {hint && <p className="mt-2 text-xs leading-snug text-muted-foreground">{hint}</p>}
    </Card>
  );
}
