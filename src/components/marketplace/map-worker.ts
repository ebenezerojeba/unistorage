/**
 * Loads MapLibre on demand and points it at the worker we serve from
 * /vendor (copied there by scripts/copy-map-worker.mjs). Without this the
 * bundled library looks for its worker beside a chunk that has no such file,
 * and the map stays blank.
 */
let loading: Promise<typeof import("maplibre-gl")> | null = null;

export function loadMapLibre() {
  loading ??= import("maplibre-gl").then((ml) => {
    ml.setWorkerUrl(`/vendor/maplibre-gl-worker.mjs?v=${ml.getVersion()}`);
    return ml;
  });
  return loading;
}
