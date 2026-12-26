"use client";

import * as React from "react";
import type { Map as MlMap, Marker } from "maplibre-gl";
import { Crosshair, MapPin, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import "maplibre-gl/dist/maplibre-gl.css";
import { loadMapLibre } from "@/components/marketplace/map-worker";

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const LAGOS: [number, number] = [3.3792, 6.5244];

export type LatLng = { lat: number; lng: number };

/**
 * Pin-drop map for a storage location. Click (or tap) to place the pin, drag to adjust,
 * or use the device's location. The exact pin is private: search shows customers only an
 * area rounded to about 1 km until they book.
 */
export function LocationPicker({ value, onChange }: { value: LatLng | null; onChange: (v: LatLng | null) => void }) {
  const container = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<MlMap | null>(null);
  const markerRef = React.useRef<Marker | null>(null);
  const mlRef = React.useRef<typeof import("maplibre-gl") | null>(null);
  const onChangeRef = React.useRef(onChange);
  const [failed, setFailed] = React.useState(false);
  const [locating, setLocating] = React.useState(false);
  const [geoError, setGeoError] = React.useState<string | null>(null);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const placeMarker = React.useCallback((v: LatLng | null) => {
    const map = mapRef.current;
    const ml = mlRef.current;
    if (!map || !ml) return;
    if (!v) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      const marker = new ml.Marker({ color: "#14543a", draggable: true }).setLngLat([v.lng, v.lat]).addTo(map);
      marker.on("dragend", () => {
        const p = marker.getLngLat();
        onChangeRef.current({ lat: round6(p.lat), lng: round6(p.lng) });
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLngLat([v.lng, v.lat]);
    }
  }, []);

  const initial = React.useRef(value);
  React.useEffect(() => {
    let cancelled = false;
    let map: MlMap | null = null;
    (async () => {
      try {
        const ml = await loadMapLibre();
        if (cancelled || !container.current) return;
        mlRef.current = ml;
        const start = initial.current;
        map = new ml.Map({
          container: container.current,
          style: STYLE_URL,
          center: start ? [start.lng, start.lat] : LAGOS,
          zoom: start ? 15 : 10.5,
          attributionControl: { compact: true },
          cooperativeGestures: true,
          dragRotate: false,
        });
        map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        map.on("click", (e) => onChangeRef.current({ lat: round6(e.lngLat.lat), lng: round6(e.lngLat.lng) }));
        mapRef.current = map;
        map.on("load", () => placeMarker(initial.current));
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [placeMarker]);

  React.useEffect(() => {
    placeMarker(value);
  }, [value, placeMarker]);

  const useMyLocation = () => {
    if (!("geolocation" in navigator)) {
      setGeoError("This browser can't share its location. Tap the map instead.");
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const v = { lat: round6(pos.coords.latitude), lng: round6(pos.coords.longitude) };
        onChange(v);
        mapRef.current?.flyTo({ center: [v.lng, v.lat], zoom: 16 });
      },
      () => {
        setLocating(false);
        setGeoError("We couldn't get your location. Tap the map to place the pin instead.");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  return (
    <div className="space-y-3">
      <div className="relative h-72 overflow-hidden rounded-2xl border bg-[#e9ece6] sm:h-80">
        <div ref={container} className="absolute! inset-0" role="application" aria-label="Map: click to place your storage location" />
        {failed && (
          <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground">The map couldn&apos;t load on this device. You can save the location without a pin.</p>
        )}
        {!value && !failed && (
          <p className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl bg-white/92 px-3 py-2 text-center text-xs font-medium shadow-sm backdrop-blur">
            <MapPin className="mr-1 inline size-3.5 text-primary" aria-hidden />
            Tap the map where your storage is
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={useMyLocation} loading={locating}>
          <Crosshair aria-hidden /> Use my current location
        </Button>
        {value && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
            <Trash2 aria-hidden /> Remove pin
          </Button>
        )}
        <span className="tnum ml-auto text-xs text-muted-foreground" aria-live="polite">
          {value ? `Pin at ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}` : "No pin yet"}
        </span>
      </div>
      {geoError && <p className="text-[0.8rem] text-destructive">{geoError}</p>}
      <p className="text-[0.8rem] leading-snug text-muted-foreground">
        Your exact pin stays private. Search shows customers an area within about 1 km, and the full address only after they book.
      </p>
    </div>
  );
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
