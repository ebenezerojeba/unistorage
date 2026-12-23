/** Inventory enums and rules, safe to import from client components (no Mongoose). */
export const INVENTORY_STATUSES = [
  "expected",
  "received",
  "in_storage",
  "collection_requested",
  "released",
  "returned",
  "damaged",
  "missing",
  "disputed",
] as const;
export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];

export const ITEM_CONDITIONS = ["new", "good", "fair", "poor", "damaged"] as const;
export type ItemCondition = (typeof ITEM_CONDITIONS)[number];

/**
 * Status changes a provider may make by hand. Everything else is done by the
 * system: check-in (expected → received/in_storage), collection requests
 * (→ collection_requested and back), verified release (→ released), return
 * delivery (→ returned, Phase 6) and disputes (→ disputed, Phase 7).
 * Damage is not reversible by the provider: it is evidence for the customer.
 */
export const PROVIDER_TRANSITIONS: Record<InventoryStatus, InventoryStatus[]> = {
  expected: [],
  received: ["in_storage", "damaged", "missing"],
  in_storage: ["damaged", "missing"],
  collection_requested: [],
  released: [],
  returned: [],
  damaged: ["missing"],
  missing: ["in_storage", "damaged"],
  disputed: [],
};

/** Statuses a note is required for, because the customer is told about them. */
export const NOTE_REQUIRED: InventoryStatus[] = ["damaged", "missing"];

/** Items that can be handed back to the customer. */
export const COLLECTABLE_STATUSES: InventoryStatus[] = ["in_storage", "damaged"];

/** Items that have left the facility. */
export const TERMINAL_STATUSES: InventoryStatus[] = ["released", "returned"];

export const MAX_ITEM_PHOTOS = 8;
