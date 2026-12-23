/**
 * Create every MongoDB index the app relies on, including the unique ones
 * that enforce idempotency (payment references, webhook event keys, booking
 * references). Production connections don't auto-build indexes, so run this
 * on every deploy that changes a schema:
 *
 *   npm run db:indexes
 *
 * It only creates missing indexes; it never drops any.
 */
import mongoose from "mongoose";
import * as models from "../src/lib/models";

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(uri, { autoIndex: false });
  for (const model of Object.values(models)) {
    await model.createIndexes();
    const names = Object.keys(await model.collection.indexInformation());
    console.log(`${model.modelName}: ${names.join(", ")}`);
  }
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
