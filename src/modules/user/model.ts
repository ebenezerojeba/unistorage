import { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import { defineModel } from "@/lib/model";
import { PRIVACY_POLICY_VERSION } from "./constants";

export const USER_ROLES = ["customer", "provider", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const USER_STATUSES = ["active", "suspended", "deleted"] as const;

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 200 },
    phone: { type: String, trim: true, maxlength: 20 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: USER_ROLES, required: true, default: "customer" },
    status: { type: String, enum: USER_STATUSES, required: true, default: "active" },
    suspendedReason: { type: String, maxlength: 500 },
    emailVerifiedAt: Date,
    /** Incremented to revoke all existing sessions (logout everywhere, suspension, password change). */
    sessionVersion: { type: Number, required: true, default: 0 },
    lastLoginAt: Date,
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil: Date,
    consent: {
      termsAcceptedAt: { type: Date, required: true },
      privacyPolicyVersion: { type: String, required: true, default: PRIVACY_POLICY_VERSION },
      marketingOptIn: { type: Boolean, default: false },
    },
    deletionRequestedAt: Date,
    deletionRequestReason: { type: String, maxlength: 300 },
    deletedAt: Date,
  },
  { timestamps: true },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ role: 1, status: 1, createdAt: -1 });
userSchema.index({ deletionRequestedAt: 1 }, { sparse: true });

export type UserAttrs = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<UserAttrs>;
export const User = defineModel("User", userSchema);
