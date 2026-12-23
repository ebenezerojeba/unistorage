import mongoose, { type Model, type Schema } from "mongoose";

/** Register a model once (Next.js hot reload re-evaluates modules). */
export function defineModel<T>(name: string, schema: Schema<T>): Model<T> {
  return (mongoose.models[name] as Model<T> | undefined) ?? mongoose.model<T>(name, schema);
}

export const { Types } = mongoose;
export type ObjectId = mongoose.Types.ObjectId;

/** Reusable integer-kobo field definition. */
export const koboField = (required = true) => ({
  type: Number,
  required,
  min: 0,
  validate: { validator: (v: unknown) => v == null || Number.isSafeInteger(v), message: "Amount must be integer kobo" },
});
