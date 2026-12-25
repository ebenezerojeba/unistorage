import { Schema, type InferSchemaType } from "mongoose";
import { defineModel, koboField } from "@/lib/model";

// ---------------------------------------------------------------- Audit log
const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: "User" },
    actorRole: { type: String, enum: ["customer", "provider", "admin", "system"], required: true },
    action: { type: String, required: true, maxlength: 80 },
    entityType: { type: String, required: true, maxlength: 60 },
    entityId: { type: String, maxlength: 60 },
    summary: { type: String, maxlength: 500 },
    metadata: { type: Schema.Types.Mixed },
    ip: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });

// ---------------------------------------------------------------- Platform settings (singleton)
const platformSettingSchema = new Schema(
  {
    key: { type: String, required: true, default: "global" },
    commissionBps: { type: Number, required: true, min: 0, max: 5_000, default: 1_500 },
    pickupFeeKobo: { ...koboField(), default: 300_000 }, // ₦3,000
    returnDeliveryFeeKobo: { ...koboField(), default: 300_000 },
    bookingHoldMinutes: { type: Number, required: true, min: 5, max: 1_440, default: 30 },
    collectionCodeTtlMinutes: { type: Number, required: true, min: 5, max: 10_080, default: 60 * 24 },
    /** Payments become eligible for a provider settlement this many days after they're received (refund window). */
    settlementHoldDays: { type: Number, required: true, min: 0, max: 90, default: 7 },
    /** Kill switch for every AI feature (Phase 9). The rest of the app never depends on AI. */
    aiEnabled: { type: Boolean, required: true, default: true },
    /** Two-person rule for Paystack payouts: the admin who drafted a settlement can't send it. */
    payoutsRequireSecondAdmin: { type: Boolean, required: true, default: false },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
platformSettingSchema.index({ key: 1 }, { unique: true });

// ---------------------------------------------------------------- Rate limit buckets
const rateLimitSchema = new Schema({
  key: { type: String, required: true },
  count: { type: Number, required: true, default: 0 },
  expiresAt: { type: Date, required: true },
});
rateLimitSchema.index({ key: 1 }, { unique: true });
rateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type AuditLogAttrs = InferSchemaType<typeof auditLogSchema>;
export type PlatformSettingAttrs = InferSchemaType<typeof platformSettingSchema>;
export const AuditLog = defineModel("AuditLog", auditLogSchema);
export const PlatformSetting = defineModel("PlatformSetting", platformSettingSchema);
export const RateLimit = defineModel("RateLimit", rateLimitSchema);
