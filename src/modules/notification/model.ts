import { Schema, type InferSchemaType } from "mongoose";
import { defineModel } from "@/lib/model";

const notificationSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, required: true, maxlength: 60 },
    title: { type: String, required: true, maxlength: 160 },
    body: { type: String, required: true, maxlength: 1000 },
    link: { type: String, maxlength: 300 },
    readAt: Date,
    emailedAt: Date,
    smsSentAt: Date,
  },
  { timestamps: true },
);
notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });

export type NotificationAttrs = InferSchemaType<typeof notificationSchema>;
export const Notification = defineModel("Notification", notificationSchema);
