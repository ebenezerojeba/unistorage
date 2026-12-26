/**
 * MapLibre runs tile parsing in a module worker that it loads from a file
 * next to its own bundle. Once Turbopack bundles the library that file no
 * longer exists, so we serve the worker from /vendor and point MapLibre at it
 * (see src/components/marketplace/map-worker.ts). Runs before `dev` and `build`.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pkgDir = path.dirname(require.resolve("maplibre-gl/package.json"));
const from = path.join(pkgDir, "dist", "maplibre-gl-worker.mjs");
const toDir = path.join(process.cwd(), "public", "vendor");
fs.mkdirSync(toDir, { recursive: true });
fs.copyFileSync(from, path.join(toDir, "maplibre-gl-worker.mjs"));
console.log("Copied the MapLibre worker to public/vendor/");
