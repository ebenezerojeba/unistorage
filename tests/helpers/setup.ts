import { afterAll, beforeEach, vi } from "vitest";
import mongoose from "mongoose";

process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret-123456";
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.PAYSTACK_SECRET_KEY ??= "sk_test_dummy";
process.env.NEXT_PUBLIC_APP_URL ??= "http://localhost:3000";
process.env.CRON_SECRET ??= "cron-secret";

// next/headers is unavailable outside a request; give tests a controllable cookie jar.
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
    has: (name: string) => jar.has(name),
  }),
  headers: async () => new Headers({ "user-agent": "vitest" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

beforeEach(async () => {
  jar.clear();
  if (mongoose.connection.readyState === 1) {
    for (const c of await mongoose.connection.db!.collections()) await c.deleteMany({});
  }
});

afterAll(async () => {
  await mongoose.disconnect();
});
