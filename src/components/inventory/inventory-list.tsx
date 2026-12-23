import * as React from "react";
import { ImageIcon } from "lucide-react";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { CATEGORY_LABELS, type StorageCategory } from "@/modules/storage/constants";
import { formatDate } from "@/lib/utils";

export type InventoryRow = {
  _id: { toString(): string };
  inventoryRef: string;
  name: string;
  category: string;
  quantity: number;
  description?: string | null;
  condition?: string | null;
  conditionNotes?: string | null;
  storageSlot?: string | null;
  status: string;
  receivedAt?: Date | string | null;
  releasedAt?: Date | string | null;
  releasedTo?: string | null;
  dimensionsCm?: { length?: number | null; width?: number | null; height?: number | null } | null;
  weightKg?: number | null;
  photoCount: number;
  aiAssisted?: boolean | null;
};

/**
 * One card per inventory record. Photos load through the access-checked
 * photo route, so the same list works for customers, providers and admins.
 */
export function InventoryList<T extends InventoryRow>({ items, actions, showSlot }: { items: T[]; actions?: (r: T) => React.ReactNode; showSlot?: boolean }) {
  return (
    <ul className="divide-y rounded-lg border">
      {items.map((r) => {
        const id = r._id.toString();
        const dims = r.dimensionsCm && [r.dimensionsCm.length, r.dimensionsCm.width, r.dimensionsCm.height].filter(Boolean);
        return (
          <li key={id} className="space-y-2 p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">
                  {r.quantity > 1 ? `${r.quantity} × ` : ""}
                  {r.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  <span className="font-mono">{r.inventoryRef}</span> · {CATEGORY_LABELS[r.category as StorageCategory] ?? r.category}
                  {showSlot && r.storageSlot ? ` · Slot ${r.storageSlot}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={r.status} />
                {r.aiAssisted && r.status === "expected" && (
                  <Badge tone="info" title="The customer listed this from an AI photo description they checked. Record what actually arrives.">
                    AI-assisted description
                  </Badge>
                )}
                {actions?.(r)}
              </div>
            </div>
            {(r.description || r.condition) && (
              <div className="space-y-0.5 text-sm text-muted-foreground">
                {r.description && <p>{r.description}</p>}
                {r.condition && (
                  <p>
                    Condition on arrival: <span className="font-medium text-foreground">{r.condition}</span>
                    {r.conditionNotes ? `: ${r.conditionNotes}` : ""}
                  </p>
                )}
                {(dims?.length || r.weightKg) && (
                  <p>
                    {dims?.length ? `${dims.join(" × ")} cm` : ""}
                    {dims?.length && r.weightKg ? " · " : ""}
                    {r.weightKg ? `${r.weightKg} kg` : ""}
                  </p>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {r.receivedAt && `Received ${formatDate(r.receivedAt, true)}`}
              {r.releasedAt && ` · Released ${formatDate(r.releasedAt, true)}${r.releasedTo ? ` to ${r.releasedTo}` : ""}`}
            </p>
            {r.photoCount > 0 && (
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: r.photoCount }, (_, i) => (
                  <a key={i} href={`/api/inventory/${id}/photos/${i}`} target="_blank" rel="noreferrer" className="block size-16 overflow-hidden rounded-md border bg-muted" aria-label={`Photo ${i + 1} of ${r.name}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- private, signed, short-lived URLs can't go through next/image */}
                    <img src={`/api/inventory/${id}/photos/${i}`} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />
                  </a>
                ))}
              </div>
            )}
            {r.photoCount === 0 && r.status !== "expected" && (
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <ImageIcon className="size-3.5" aria-hidden /> No photos yet
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
