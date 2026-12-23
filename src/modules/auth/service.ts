import "server-only";
import { connectDB } from "@/lib/db";
import { AppError, conflict, unauthenticated } from "@/lib/errors";
import { User } from "@/modules/user/model";
import { audit } from "@/modules/admin/audit";
import { hashPassword, verifyPassword } from "./password";
import type { z } from "zod";
import type { registerSchema, loginSchema } from "./schemas";

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
// A real hash, computed once, so login takes similar time whether or not the email exists.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword("dummy-password-for-timing-only"));

export async function registerUser(input: z.output<typeof registerSchema>) {
  await connectDB();
  if (await User.exists({ email: input.email })) throw conflict("An account with this email already exists");
  const user = await User.create({
    name: input.name,
    email: input.email,
    phone: input.phone,
    passwordHash: await hashPassword(input.password),
    role: input.role,
    consent: { termsAcceptedAt: new Date(), marketingOptIn: input.marketingOptIn ?? false },
  });
  await audit({ id: user.id, role: input.role }, "user.register", { type: "User", id: user.id });
  return user;
}

export async function authenticate(input: z.output<typeof loginSchema>) {
  await connectDB();
  const user = await User.findOne({ email: input.email }).select("+passwordHash");
  if (!user) {
    await verifyPassword(input.password, await getDummyHash());
    throw unauthenticated("Incorrect email or password");
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new AppError("RATE_LIMITED", "Too many failed attempts. Try again in a few minutes.");
  }
  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) {
    user.failedLoginAttempts = (user.failedLoginAttempts ?? 0) + 1;
    if (user.failedLoginAttempts >= MAX_FAILED) {
      user.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60_000);
      user.failedLoginAttempts = 0;
    }
    await user.save();
    throw unauthenticated("Incorrect email or password");
  }
  if (user.status !== "active") throw new AppError("FORBIDDEN", "This account is suspended. Contact support.");
  user.failedLoginAttempts = 0;
  user.lockedUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();
  await audit({ id: user.id, role: user.role }, "user.login", { type: "User", id: user.id });
  return user;
}
