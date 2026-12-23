import { beforeAll, describe, expect, it } from "vitest";
import { useDb } from "../helpers/db";
import { authenticate, registerUser } from "@/modules/auth/service";
import { registerSchema } from "@/modules/auth/schemas";
import { createSession, getCurrentUser, requireUser } from "@/modules/auth/session";
import { User } from "@/modules/user/model";
import { AuditLog } from "@/modules/admin/model";

const base = {
  name: "Ada Obi",
  email: "ADA@example.com",
  phone: "08031234567",
  password: "Str0ngPassword",
  role: "customer",
  acceptTerms: true,
};

describe("auth", () => {
  beforeAll(useDb);

  it("registers with a hashed password that is never selected by default", async () => {
    const user = await registerUser(registerSchema.parse(base));
    expect(user.email).toBe("ada@example.com");
    expect(await User.findById(user.id).lean()).not.toHaveProperty("passwordHash");
    const withHash = await User.findById(user.id).select("+passwordHash").lean();
    expect(withHash!.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(await AuditLog.countDocuments({ action: "user.register" })).toBe(1);
  });

  it("rejects duplicate emails, weak passwords and self-registration as admin", async () => {
    await registerUser(registerSchema.parse(base));
    await expect(registerUser(registerSchema.parse(base))).rejects.toThrow(/already exists/);
    expect(() => registerSchema.parse({ ...base, password: "short" })).toThrow();
    expect(() => registerSchema.parse({ ...base, role: "admin" })).toThrow();
    expect(() => registerSchema.parse({ ...base, acceptTerms: false })).toThrow();
  });

  it("locks the account after repeated failures", async () => {
    await registerUser(registerSchema.parse(base));
    for (let i = 0; i < 5; i++) {
      await expect(authenticate({ email: "ada@example.com", password: "wrong" })).rejects.toThrow(/Incorrect/);
    }
    await expect(authenticate({ email: "ada@example.com", password: "Str0ngPassword" })).rejects.toThrow(/Too many/);
  });

  it("gives the same error for unknown emails", async () => {
    await expect(authenticate({ email: "nobody@example.com", password: "x" })).rejects.toThrow(/Incorrect email or password/);
  });

  it("takes the role from the database and revokes sessions on version bump or suspension", async () => {
    const user = await registerUser(registerSchema.parse(base));
    await createSession(user);
    expect((await getCurrentUser())?.role).toBe("customer");
    await expect(requireUser(["admin"])).rejects.toThrow(/permission/);

    // Outside React Server Components, react cache() does not memoize, so each call re-checks the DB.
    await User.updateOne({ _id: user.id }, { $inc: { sessionVersion: 1 } });
    expect(await getCurrentUser()).toBeNull();

    await createSession((await User.findById(user.id))!);
    expect(await getCurrentUser()).not.toBeNull();
    await User.updateOne({ _id: user.id }, { status: "suspended" });
    expect(await getCurrentUser()).toBeNull();
    await expect(requireUser()).rejects.toThrow(/sign in/);
  });
});
