"use client";

import * as React from "react";
import Image from "next/image";
import { Warehouse } from "lucide-react";
import { cn } from "@/lib/utils";

export function PhotoGallery({ photos, title }: { photos: { url: string }[]; title: string }) {
  const [index, setIndex] = React.useState(0);
  const current = photos[index];
  if (!current) {
    return (
      <div className="flex aspect-[16/9] items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <Warehouse className="size-12" aria-hidden />
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="relative aspect-[16/9] overflow-hidden rounded-xl bg-muted">
        <Image src={current.url} alt={`${title}, photo ${index + 1} of ${photos.length}`} fill priority sizes="(min-width: 1024px) 66vw, 100vw" className="object-cover" />
      </div>
      {photos.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Photos">
          {photos.map((p, i) => (
            <li key={p.url} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show photo ${i + 1}`}
                aria-current={i === index}
                className={cn("relative block h-16 w-24 overflow-hidden rounded-md border-2", i === index ? "border-primary" : "border-transparent opacity-75 hover:opacity-100")}
              >
                <Image src={p.url} alt="" fill sizes="96px" className="object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
