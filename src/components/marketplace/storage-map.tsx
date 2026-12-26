"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import type { Map as MlMap, Marker } from "maplibre-gl";
import { AnimatePresence, motion } from "motion/react";
import { MapPin, Warehouse, X } from "lucide-react";
import { duration, ease } from "@/lib/motion";
import { cn } from "@/lib/utils";
import "maplibre-gl/dist/maplibre-gl.css";
import { loadMapLibre } from "./map-worker";

export type MapPoint = {
  id: string;
  slug: string;
  title: string;
  area: string;
  /** Approximate (rounded server-side): exact store addresses are private until booking. */
  lng: number;
  lat: number;
  priceLabel?: string;
  photoUrl?: string;
  availableLabel: string;
};

/** Free, key-less vector tiles from OpenFreeMap (OpenStreetMap data). */
const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const LAGOS: [number, number] = [3.3792, 6.5244];

/**
 * Interactive map of search results. Markers are price pills at each listing's approximate
 * area. Hovering a card highlights its marker (no camera movement, which would be jarring);
 * clicking a marker selects it and shows a preview card. MapLibre itself honours
 * prefers-reduced-motion for camera animations.
 */
export function StorageMap({ points, activeId, onActive, className }: { points: MapPoint[]; activeId: string | null; onActive: (id: string | null) => void; className?: string }) {
  const container = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<MlMap | null>(null);
  const markers = React.useRef(new Map<string, { marker: Marker; el: HTMLButtonElement }>());
  const [selected, setSelected] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [mapReady, setMapReady] = React.useState(0);
  const onActiveRef = React.useRef(onActive);
  React.useEffect(() => {
    onActiveRef.current = onActive;
  }, [onActive]);

  // Create the map once.
  React.useEffect(() => {
    const store = markers.current;
    let cancelled = false;
    let map: MlMap | null = null;
    (async () => {
      try {
        const ml = await loadMapLibre();
        if (cancelled || !container.current) return;
        map = new ml.Map({
          container: container.current,
          style: STYLE_URL,
          center: LAGOS,
          zoom: 10,
          attributionControl: { compact: true },
          cooperativeGestures: true, // page scroll isn't hijacked on touch screens
          dragRotate: false,
          pitchWithRotate: false,
        });
        map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        map.touchZoomRotate.disableRotation();
        map.on("click", () => setSelected(null));
        mapRef.current = map;
        // Markers are added by the effect below once the map exists.
        setMapReady((n) => n + 1);
      } catch {
        if (!cancelled) setFailed(true); // e.g. WebGL unavailable
      }
    })();
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      store.clear();
    };
  }, []);

  // Sync markers with the points.
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;
    (async () => {
      const ml = await loadMapLibre();
      if (cancelled) return;
      const seen = new Set<string>();
      for (const p of points) {
        seen.add(p.id);
        if (markers.current.has(p.id)) continue;
        const el = document.createElement("button");
        el.type = "button";
        el.className = "ss-map-pill";
        el.textContent = p.priceLabel ?? p.area;
        el.setAttribute("aria-label", `${p.title}, ${p.area}${p.priceLabel ? `, from ${p.priceLabel}` : ""}`);
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          setSelected(p.id);
          onActiveRef.current(p.id);
          map.easeTo({ center: [p.lng, p.lat], offset: [0, -60], duration: 500 });
        });
        el.addEventListener("mouseenter", () => onActiveRef.current(p.id));
        el.addEventListener("mouseleave", () => onActiveRef.current(null));
        const marker = new ml.Marker({ element: el, anchor: "bottom" }).setLngLat([p.lng, p.lat]).addTo(map);
        markers.current.set(p.id, { marker, el });
      }
      for (const [id, { marker }] of markers.current) {
        if (!seen.has(id)) {
          marker.remove();
          markers.current.delete(id);
        }
      }
      if (points.length === 1) {
        map.jumpTo({ center: [points[0]!.lng, points[0]!.lat], zoom: 12.5 });
      } else if (points.length > 1) {
        const lngs = points.map((p) => p.lng);
        const lats = points.map((p) => p.lat);
        map.fitBounds(
          [
            [Math.min(...lngs), Math.min(...lats)],
            [Math.max(...lngs), Math.max(...lats)],
          ],
          { padding: { top: 96, bottom: 72, left: 72, right: 72 }, maxZoom: 13.5, duration: 0 },
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [points, mapReady]);

  // Reflect hover/selection on markers.
  React.useEffect(() => {
    for (const [id, { el }] of markers.current) setMarkerActive(el, id === activeId || id === selected);
  }, [activeId, selected, mapReady, points]);

  const sel = points.find((p) => p.id === selected);

  return (
    <div className={cn("relative isolate overflow-hidden rounded-3xl border border-border/80 bg-[#e9ece6] shadow-soft", className)}>
      <div ref={container} className="absolute! inset-0" role="region" aria-label="Map of storage locations" />
      {failed && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground">
          <p>
            <MapPin className="mx-auto mb-2 size-6" aria-hidden />
            The map couldn&apos;t load on this device. Every listing is still in the list.
          </p>
        </div>
      )}
      <p className="pointer-events-none absolute left-3 top-3 z-10 rounded-full bg-white/90 px-3 py-1.5 text-[0.7rem] font-medium text-muted-foreground shadow-sm backdrop-blur">
        Approximate areas · exact address shared after booking
      </p>
      <AnimatePresence>
        {sel && (
          <motion.div
            key={sel.id}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0, transition: { duration: duration.base, ease: ease.outQuint } }}
            exit={{ opacity: 0, y: 10, transition: { duration: duration.fast } }}
            className="absolute inset-x-3 bottom-3 z-10 sm:left-auto sm:right-3 sm:w-80"
          >
            <div className="relative flex gap-3 rounded-2xl border border-border/80 bg-card p-2.5 shadow-float">
              <Link href={`/storage/${sel.slug}`} className="flex min-w-0 flex-1 gap-3 rounded-xl">
                <span className="relative grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-[#ece5d7] text-primary">
                  {sel.photoUrl ? <Image src={sel.photoUrl} alt="" fill sizes="80px" className="object-cover" /> : <Warehouse className="size-6" aria-hidden />}
                </span>
                <span className="min-w-0 py-1 pr-6">
                  <span className="line-clamp-2 font-display text-sm font-semibold leading-snug">{sel.title}</span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">{sel.area}</span>
                  <span className="mt-1.5 flex items-center gap-2 text-xs">
                    {sel.priceLabel && <span className="tnum font-bold">From {sel.priceLabel}</span>}
                    <span className="font-medium text-emerald">{sel.availableLabel}</span>
                  </span>
                </span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  setSelected(null);
                  onActive(null);
                }}
                aria-label="Close preview"
                className="absolute right-2 top-2 grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-muted"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Markers are DOM nodes owned by MapLibre, so their state is set directly. */
function setMarkerActive(el: HTMLElement, on: boolean) {
  el.setAttribute("data-active", on ? "true" : "false");
  el.style.zIndex = on ? "2" : "1";
}
