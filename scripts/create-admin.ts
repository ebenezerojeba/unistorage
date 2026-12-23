/**
 * Create (or promote) the first administrator.
 *
 *   ADMIN_EMAIL=you@example.com npm run create-admin -- "Full Name"
 *
 * Prompts for a password on stdin (not echoed to shell history). Admins
 * cannot be created through the public registration API.
 */
import mongoose from "mongoose";
import { createInterface } from "node:readline/promises";
import bcrypt from "bcryptjs";
import { User } from "../src/modules/user/model";
import { AuditLog } from "../src/modules/admin/model";

async function main() {
  const uri = process.env.MONGODB_URI;
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const name = process.argv[2] ?? "STORESPACE Admin";
  if (!uri) throw new Error("MONGODB_URI is not set");
  if (!email) throw new Error("ADMIN_EMAIL is not set");

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const password = (process.env.ADMIN_PASSWORD ?? (await rl.question("Admin password (min 12 chars): "))).trim();
  rl.close();
  if (password.length < 12) throw new Error("Password must be at least 12 characters");

  await mongoose.connect(uri);
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.findOneAndUpdate(
    { email },
    {
      $set: { role: "admin", status: "active", passwordHash },
      $inc: { sessionVersion: 1 },
      $setOnInsert: { name, email, consent: { termsAcceptedAt: new Date(), privacyPolicyVersion: "2026-01" } },
    },
    { upsert: true, returnDocument: "after" },
  );
  await AuditLog.create({ actorRole: "system", action: "admin.bootstrap", entityType: "User", entityId: user.id, summary: `Admin ensured for ${email}` });
  console.log(`Administrator ready: ${email}`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
