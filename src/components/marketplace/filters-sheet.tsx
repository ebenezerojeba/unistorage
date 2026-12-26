"use client";

import * as React from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";

/** "All filters" button that opens the full filter form (a bottom sheet on phones). */
export function FiltersSheet({ activeCount, children }: { activeCount: number; children: React.ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="shrink-0">
          <SlidersHorizontal aria-hidden /> Filters
          {activeCount > 0 && (
            <span className="tnum grid size-5 place-items-center rounded-full bg-primary text-[0.68rem] font-bold text-primary-foreground" aria-label={`${activeCount} active`}>
              {activeCount}
            </span>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent title="Filters" description="Narrow down storage by place, price, size and services." className="sm:max-w-xl">
        {children}
      </DialogContent>
    </Dialog>
  );
}
