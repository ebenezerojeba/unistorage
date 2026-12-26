"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import { List, Map as MapIcon } from "lucide-react";
import { ListingCard } from "./listing-card";
import type { MapPoint } from "./storage-map";
import { fadeUp, stagger } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { SearchResult } from "@/modules/storage/search";
import type { DurationUnit } from "@/modules/storage/constants";

// The map (and its ~800 kB library) loads only when a map is actually shown.
const StorageMap = dynamic(() => import("./storage-map").then((m) => m.StorageMap), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-shimmer rounded-3xl bg-[linear-gradient(90deg,#e9ece6_0%,#f1f3ee_50%,#e9ece6_100%)] bg-[length:200%_100%]" />,
});

/**
 * Results grid with a synchronised map. Desktop: list and sticky map side by side, and hovering
 * a card highlights its marker. Phones: list first, with a floating button to switch to the map.
 * `resultsKey` changes whenever the search changes, so new results animate in.
 */
export function SearchResults({
  items, points, highlight, fromLabel, resultsKey,
}: {
  items: SearchResult[];
  points: MapPoint[];
  highlight?: DurationUnit;
  fromLabel?: string;
  resultsKey: string;
}) {
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [mobileView, setMobileView] = React.useState<"list" | "map">("list");
  const [wide, setWide] = React.useState(false);
  const hasMap = points.length > 0;

  React.useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const showMap = hasMap && (wide || mobileView === "map");
  const unmapped = items.length - points.length;

  return (
    <div className={cn("relative", hasMap && "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] lg:gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]")}>
      <div className={cn(mobileView === "map" && hasMap && "hidden lg:block")}>
        <motion.div
          key={resultsKey}
          className={cn("grid gap-5 sm:grid-cols-2", hasMap ? "xl:grid-cols-2" : "lg:grid-cols-3")}
          initial="hidden"
          animate="show"
          variants={stagger(0.05)}
        >
          {items.map((l) => (
            <motion.div
              key={l.id}
              variants={fadeUp}
              onMouseEnter={() => setActiveId(l.id)}
              onMouseLeave={() => setActiveId(null)}
              onFocusCapture={() => setActiveId(l.id)}
              onBlurCapture={() => setActiveId(null)}
              className={cn("rounded-3xl transition-shadow duration-300", activeId === l.id && hasMap && "ring-2 ring-primary/40 ring-offset-4 ring-offset-background")}
            >
              <ListingCard listing={l} highlight={highlight} fromLabel={fromLabel} />
            </motion.div>
          ))}
        </motion.div>
      </div>

      {hasMap && (
        <div className={cn("lg:block", mobileView === "map" ? "block" : "hidden")}>
          <div className="h-[calc(100dvh-11rem)] min-h-[26rem] lg:sticky lg:top-24 lg:h-[calc(100dvh-7.5rem)]">
            {showMap && <StorageMap points={points} activeId={activeId} onActive={setActiveId} className="h-full w-full" />}
          </div>
          {unmapped > 0 && <p className="mt-2 text-xs text-muted-foreground">{unmapped} of these listings haven&apos;t added a map location yet and appear in the list only.</p>}
        </div>
      )}

      {hasMap && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-30 flex justify-center lg:hidden">
          <AnimatePresence mode="wait" initial={false}>
            <motion.button
              key={mobileView}
              type="button"
              initial={{ opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              onClick={() => {
                setMobileView((v) => (v === "list" ? "map" : "list"));
                window.scrollTo({ top: 0 });
              }}
              className="pointer-events-auto inline-flex h-12 items-center gap-2 rounded-full bg-forest px-5 text-sm font-semibold text-white shadow-float active:scale-95"
            >
              {mobileView === "list" ? (
                <>
                  <MapIcon className="size-4" aria-hidden /> Show map
                </>
              ) : (
                <>
                  <List className="size-4" aria-hidden /> Show list
                </>
              )}
            </motion.button>
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
