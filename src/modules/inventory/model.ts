import { Schema, type InferSchemaType } from "mongoose";
import { defineModel } from "@/lib/model";
import { STORAGE_CATEGORIES } from "@/modules/storage/model";

import { INVENTORY_STATUSES, ITEM_CONDITIONS } from "./constants";
export { INVENTORY_STATUSES, ITEM_CONDITIONS };
export type { InventoryStatus, ItemCondition } from "./constants";

const inventoryRecordSchema = new Schema(
  {
    inventoryRef: { type: String, required: true },
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    bookingReference: { type: String, required: true },
    bookingItem: { type: Schema.Types.ObjectId, ref: "BookingItem" },
    customer: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: Schema.Types.ObjectId, ref: "ProviderProfile", required: true },
    location: { type: Schema.Types.ObjectId, ref: "StorageLocation", required: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    category: { type: String, enum: STORAGE_CATEGORIES, required: true },
    description: { type: String, trim: true, maxlength: 1000 },
    quantity: { type: Number, required: true, min: 1, validate: Number.isInteger },
    /**
     * Photos of a customer's belongings are private Cloudinary assets, shown
     * only through short-lived signed URLs to the customer, the provider and admins.
     */
    photos: {
      type: [
        {
          publicId: { type: String, required: true },
          format: { type: String, required: true },
          uploadedAt: { type: Date, required: true },
          uploadedBy: { type: Schema.Types.ObjectId, ref: "User" },
          _id: false,
        },
      ],
      default: [],
    },
    condition: { type: String, enum: ITEM_CONDITIONS },
    conditionNotes: { type: String, maxlength: 1000 },
    dimensionsCm: { length: Number, width: Number, height: Number },
    weightKg: { type: Number, min: 0 },
    storageSlot: { type: String, trim: true, maxlength: 80 }, // shelf / bay label inside the facility
    status: { type: String, enum: INVENTORY_STATUSES, required: true, default: "expected" },
    receivedAt: Date,
    receivedBy: { type: Schema.Types.ObjectId, ref: "User" },
    /** Who declared the record: the customer (expected) or the provider at check-in. */
    createdByRole: { type: String, enum: ["customer", "provider"], required: true },
    /** The customer's description started as an AI draft from photos, which they checked before saving. */
    aiAssisted: { type: Boolean, default: false },
    collectionRequest: { type: Schema.Types.ObjectId, ref: "CollectionRequest" },
    /** Status to restore if the collection request is cancelled or rejected. */
    statusBeforeCollection: { type: String, enum: INVENTORY_STATUSES },
    releasedAt: Date,
    releasedBy: { type: Schema.Types.ObjectId, ref: "User" },
    releasedTo: { type: String, maxlength: 160 },
    history: {
      type: [
        {
          status: { type: String, enum: INVENTORY_STATUSES, required: true },
          at: { type: Date, required: true },
          by: { type: Schema.Types.ObjectId, ref: "User" },
          note: { type: String, maxlength: 500 },
          _id: false,
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);
inventoryRecordSchema.index({ inventoryRef: 1 }, { unique: true });
inventoryRecordSchema.index({ booking: 1, status: 1 });
inventoryRecordSchema.index({ bookingItem: 1, status: 1 });
inventoryRecordSchema.index({ customer: 1, status: 1 });
inventoryRecordSchema.index({ provider: 1, status: 1, updatedAt: -1 });

export type InventoryRecordAttrs = InferSchemaType<typeof inventoryRecordSchema>;
export const InventoryRecord = defineModel("InventoryRecord", inventoryRecordSchema);
