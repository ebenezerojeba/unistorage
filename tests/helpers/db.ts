import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import "@/lib/models";

/** Connect and make sure indexes (incl. unique ones) exist before tests rely on them. */
export async function useDb() {
  await connectDB();
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
}
