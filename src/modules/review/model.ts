import { Schema, type InferSchemaType } from "mongoose";
import { defineModel } from "@/lib/model";

const reviewSchema = new Schema(
  {
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    customer: { type: Schema.Types.ObjectId, ref: "User", required: true },
    listing: { type: Schema.Types.ObjectId, ref: "StorageListing", required: true },
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
    comment: { type: String, trim: true, maxlength: 2000 },
    status: { type: String, enum: ["published", "hidden"], default: "published" },
  },
  { timestamps: true },
);
reviewSchema.index({ booking: 1 }, { unique: true });
reviewSchema.index({ listing: 1, status: 1, createdAt: -1 });

export type ReviewAttrs = InferSchemaType<typeof reviewSchema>;
export const Review = defineModel("Review", reviewSchema);
