"use client";

import * as React from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ListingPlaceholder } from "./listing-card";
import { duration, ease } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** Listing photos with a soft crossfade between them. Photos only ever come from the provider. */
export function PhotoGallery({ photos, title, model = "space", area }: { photos: { url: string }[]; title: string; model?: "item" | "space"; area?: string }) {
  const [index, setIndex] = React.useState(0);
  const current = photos[index];
  if (!current) {
    return (
      <div className="aspect-[16/10] overflow-hidden rounded-[1.75rem] sm:aspect-[16/9]">
        <ListingPlaceholder model={model} area={area} />
      </div>
    );
  }
  const go = (d: number) => setIndex((i) => (i + d + photos.length) % photos.length);
  return (
    <div className="space-y-3">
      <div
        className="group relative aspect-[16/10] overflow-hidden rounded-[1.75rem] bg-muted shadow-soft sm:aspect-[16/9]"
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") go(-1);
          if (e.key === "ArrowRight") go(1);
        }}
      >
        <AnimatePresence initial={false}>
          <motion.div
            key={current.url}
            className="absolute inset-0"
            initial={{ opacity: 0, scale: 1.02 }}
            animate={{ opacity: 1, scale: 1, transition: { duration: duration.slow, ease: ease.outQuint } }}
            exit={{ opacity: 0, transition: { duration: duration.base } }}
          >
            <Image src={current.url} alt={`${title}, photo ${index + 1} of ${photos.length}`} fill preload={index === 0} sizes="(min-width: 1024px) 66vw, 100vw" className="object-cover" />
          </motion.div>
        </AnimatePresence>
        {photos.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Previous photo"
              className="absolute left-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow-lift backdrop-blur transition-opacity hover:bg-white sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Next photo"
              className="absolute right-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow-lift backdrop-blur transition-opacity hover:bg-white sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
            >
              <ChevronRight className="size-5" />
            </button>
            <span className="tnum absolute bottom-3 right-3 rounded-full bg-black/55 px-2.5 py-1 text-xs font-medium text-white backdrop-blur">
              {index + 1} / {photos.length}
            </span>
          </>
        )}
      </div>
      {photos.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]" aria-label="Photos">
          {photos.map((p, i) => (
            <li key={p.url} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show photo ${i + 1}`}
                aria-current={i === index}
                className={cn(
                  "relative block h-16 w-24 overflow-hidden rounded-xl ring-2 ring-offset-2 ring-offset-background transition-[opacity,box-shadow]",
                  i === index ? "ring-primary" : "opacity-70 ring-transparent hover:opacity-100",
                )}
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
