/** Collection enums, safe to import from client components (no Mongoose). */
export const COLLECTION_METHODS = ["in_person", "return_delivery"] as const;
export type CollectionMethod = (typeof COLLECTION_METHODS)[number];
export const COLLECTION_STATUSES = ["requested", "approved", "rejected", "completed", "cancelled"] as const;
export type CollectionStatus = (typeof COLLECTION_STATUSES)[number];
export const OPEN_COLLECTION_STATUSES: CollectionStatus[] = ["requested", "approved"];

/** Wrong codes allowed before the code is voided and the customer must get a new one. */
export const MAX_CODE_ATTEMPTS = 5;
export const COLLECTION_CODE_DIGITS = 6;
/** How far ahead a customer can ask to collect. */
export const MAX_COLLECTION_ADVANCE_DAYS = 60;
