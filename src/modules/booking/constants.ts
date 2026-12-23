/** Booking enums, safe to import from client components (no Mongoose). */
export const BOOKING_STATUSES = ["pending_payment", "confirmed", "active", "completed", "cancelled", "expired"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const PAYMENT_STATES = ["unpaid", "paid", "partially_refunded", "refunded"] as const;
export const FULFILMENT_METHODS = ["drop_off", "pickup"] as const;
export const BILLING_MODES = ["upfront", "monthly_recurring"] as const;
export type BillingMode = (typeof BILLING_MODES)[number];
