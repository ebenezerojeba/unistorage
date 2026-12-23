/** Logistics enums, safe to import from client components (no Mongoose). */
export const LOGISTICS_TYPES = ["pickup", "return_delivery"] as const;
export type LogisticsType = (typeof LOGISTICS_TYPES)[number];
export const LOGISTICS_STATUSES = ["awaiting_payment", "requested", "assigned", "in_transit", "delivered", "completed", "cancelled"] as const;
export type LogisticsStatus = (typeof LOGISTICS_STATUSES)[number];
/** Statuses where a job is live for operations. */
export const OPEN_LOGISTICS_STATUSES: LogisticsStatus[] = ["requested", "assigned", "in_transit", "delivered"];
export const LOGISTICS_TYPE_LABELS: Record<LogisticsType, string> = { pickup: "Pickup to storage", return_delivery: "Return delivery" };
