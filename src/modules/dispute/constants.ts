/** Dispute enums and labels, safe to import from client components (no Mongoose). */
export const DISPUTE_CATEGORIES = ["damaged_item", "missing_item", "billing", "service_quality", "logistics", "other"] as const;
export type DisputeCategory = (typeof DISPUTE_CATEGORIES)[number];
export const DISPUTE_STATUSES = ["open", "investigating", "resolved", "rejected"] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];
export const OPEN_DISPUTE_STATUSES: DisputeStatus[] = ["open", "investigating"];
/** Open disputes one booking can have at a time. */
export const MAX_OPEN_DISPUTES_PER_BOOKING = 3;

export const DISPUTE_CATEGORY_LABELS: Record<DisputeCategory, string> = {
  damaged_item: "An item was damaged",
  missing_item: "An item is missing",
  billing: "Billing or payment",
  service_quality: "Service at the storage location",
  logistics: "Pickup or delivery",
  other: "Something else",
};
