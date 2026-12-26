/**
 * Security checks against the running production build: headers, cookies,
 * CSRF, authentication, authorization (incl. cross-account access),
 * injection, rate limiting, signed webhooks and cron, and data exposure.
 */
import { createHmac, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { client, ctx, lagosDay } from "./http";

let db: mongoose.mongo.Db;
beforeAll(async () => {
  await mongoose.connect(ctx().mongoUri);
  db = mongoose.connection.db!;
});
afterAll(() => mongoose.disconnect());

const sessions = () => ctx().sessions;
const fx = () => ctx().fixtures;
const ip = () => `198.51.100.${Math.floor(Math.random() * 250) + 1}`;

describe("transport and headers", () => {
  it("sends the security headers on pages and API responses, and hides the framework", async () => {
    for (const path of ["/", "/api/health"]) {
      const r = await client().call(path);
      expect(r.status).toBe(200);
      expect(r.headers.get("x-frame-options")).toBe("DENY");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("strict-transport-security")).toMatch(/max-age=\d{7,}/);
      expect(r.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
      expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(r.headers.get("x-powered-by")).toBeNull();
    }
  });

  it("issues an HttpOnly, Secure, SameSite=Lax session cookie", async () => {
    const r = await client(undefined, { ip: ip() }).call("/api/auth/login", { body: { email: "other@e2e.test", password: ctx().password } });
    expect(r.status).toBe(200);
    const c = r.cookies.find((x) => x.startsWith("ss_session="))!;
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/Secure/i);
    expect(c).toMatch(/SameSite=Lax/i);
    expect(c).toMatch(/Path=\//);
    expect(JSON.stringify(r.json)).not.toMatch(/passwordHash|sessionVersion/);
  });
});

describe("CSRF", () => {
  it("blocks state-changing calls from another origin or a cross-site context", async () => {
    const c = client(sessions().customer);
    const body = { name: "Box", category: "bags_suitcases", quantity: 1 };
    expect((await c.call(`/api/bookings/${fx().bookingId}/inventory`, { body, origin: "https://evil.example" })).status).toBe(403);
    expect((await c.call(`/api/bookings/${fx().bookingId}/inventory`, { body, origin: null, headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(403);
    expect((await c.call("/api/auth/logout", { body: {}, origin: "https://evil.example" })).status).toBe(403);
  });

  it("keeps the signed webhook reachable from Paystack's servers", async () => {
    const r = await client().call("/api/webhooks/paystack", { raw: JSON.stringify({ event: "charge.success", data: {} }), headers: { "Content-Type": "application/json", "x-paystack-signature": "bad" }, origin: "https://paystack.co" });
    expect(r.status).toBe(401);
  });
});

describe("authentication", () => {
  it("requires a session for private APIs and pages", async () => {
    const anon = client();
    expect((await anon.call("/api/account/export")).status).toBe(401);
    expect((await anon.call("/api/bookings", { body: {} })).status).toBe(401);
    const page = await anon.call("/customer/bookings?x=1");
    expect(page.status).toBeGreaterThanOrEqual(300);
    expect(page.status).toBeLessThan(400);
    expect(page.location).toContain("/login?next=%2Fcustomer%2Fbookings%3Fx%3D1");
  });

  it("treats forged and tampered session cookies as signed out", async () => {
    const forged = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: fx().adminId, sv: 0 })).toString("base64url")}.${randomBytes(32).toString("base64url")}`;
    expect((await client(forged).call("/api/account/export")).status).toBe(401);
    const real = sessions().customer;
    const tampered = real.slice(0, -3) + (real.endsWith("A") ? "BBB" : "AAA");
    expect((await client(tampered).call("/api/account/export")).status).toBe(401);
    expect((await client(sessions().customer).call("/api/account/export")).status).toBe(200);
  });

  it("rejects operator injection in login instead of matching any user", async () => {
    const r = await client(undefined, { ip: ip() }).call("/api/auth/login", { body: { email: { $ne: null }, password: { $ne: null } } });
    expect(r.status).toBe(422);
    expect(r.cookies.some((c) => c.startsWith("ss_session="))).toBe(false);
  });

  it("locks an account after 5 wrong passwords, even for the right password", async () => {
    const email = fx().lockoutEmail;
    for (let i = 0; i < 5; i++) expect((await client(undefined, { ip: ip() }).call("/api/auth/login", { body: { email, password: "wrong-password-1" } })).status).toBe(401);
    const r = await client(undefined, { ip: ip() }).call("/api/auth/login", { body: { email, password: ctx().password } });
    expect(r.status).not.toBe(200);
    expect(r.cookies.some((c) => c.startsWith("ss_session="))).toBe(false);
  });

  it("rate-limits sign-in attempts from one address", async () => {
    const addr = "203.0.113.77";
    const statuses: number[] = [];
    for (let i = 0; i < 22; i++) statuses.push((await client(undefined, { ip: addr }).call("/api/auth/login", { body: { email: `nobody${i}@e2e.test`, password: "whatever-123" } })).status);
    expect(statuses.slice(0, 20).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(20)).toEqual([429, 429]);
  });

  it("never lets anyone register as an administrator", async () => {
    const email = `mallory-${Date.now()}@e2e.test`;
    const r = await client(undefined, { ip: ip() }).call("/api/auth/register", { body: { name: "Mallory", email, phone: "08031234567", password: "Str0ngPassword!", role: "admin", acceptTerms: true } });
    expect(r.status).toBe(422);
    expect(await db.collection("users").findOne({ email })).toBeNull();
  });
});

describe("authorization", () => {
  it("checks roles on the server, whatever the client claims", async () => {
    const cust = client(sessions().customer);
    expect((await cust.call("/api/admin/settings", { method: "PATCH", body: { commissionPercent: "0" } })).status).toBe(403);
    expect((await cust.call(`/api/admin/users/${fx().otherId}/suspend`, { body: { reason: "nope nope" } })).status).toBe(403);
    expect((await cust.call(`/api/provider/bookings/${fx().bookingId}/inventory`, { body: { name: "Not my booking", category: "bags_suitcases", quantity: 1, condition: "good" } })).status).toBe(403);
    expect((await client(sessions().providerA).call("/api/bookings", { body: {} })).status).toBe(403);
    expect((await client(sessions().providerA).call("/api/admin/settlements", { body: { providerId: fx().providerAId } })).status).toBe(403);
    const page = await cust.call("/admin");
    expect(page.status).toBeGreaterThanOrEqual(300);
    expect(page.location).not.toContain("/admin");
  });

  it("keeps one customer out of another's booking, belongings and photos", async () => {
    const other = client(sessions().other);
    const page = await other.call(`/customer/bookings/${fx().bookingId}`);
    expect(page.text).not.toContain("BK-E2E00001");
    expect(page.text).not.toContain("Blue hard-shell suitcase");
    expect((await other.call(`/api/bookings/${fx().bookingId}/inventory`, { body: { name: "Mine now", category: "bags_suitcases", quantity: 1 } })).status).toBe(404);
    expect((await other.call(`/api/bookings/${fx().bookingId}/disputes`, { body: { category: "other", subject: "Not mine", description: "Trying to report on a booking that isn't mine." } })).status).toBe(404);
    const rec = await db.collection("inventoryrecords").findOne({ inventoryRef: "INV-E2E00001" });
    expect([403, 404]).toContain((await other.call(`/api/inventory/${rec!._id}/photos/0`)).status);
  });

  it("keeps one provider out of another provider's bookings", async () => {
    const b = client(sessions().providerB);
    const page = await b.call(`/provider/bookings/${fx().bookingId}`);
    expect(page.text).not.toContain("BK-E2E00001");
    expect((await b.call(`/api/provider/bookings/${fx().bookingId}/inventory`, { body: { name: "Not my booking", category: "bags_suitcases", quantity: 1, condition: "good" } })).status).toBe(404);
  });

  it("stops a suspended provider from taking in new belongings", async () => {
    const r = await client(sessions().providerSuspended).call(`/api/provider/bookings/${fx().bookingId}/inventory`, { body: { name: "Not my booking", category: "bags_suitcases", quantity: 1, condition: "good" } });
    expect(r.status).toBe(403);
  });
});

describe("data exposure", () => {
  it("never shows unverified or suspended listings", async () => {
    for (const slug of fx().hiddenSlugs) {
      const r = await client().call(`/storage/${slug}`);
      expect(r.text).not.toMatch(/Unverified listing|Hidden suspended listing/);
    }
    const search = await client().call("/search?q=lagos");
    expect(search.status).toBe(200);
    expect(search.text).toContain("Suitcase storage near UNILAG");
    expect(search.text).not.toMatch(/Unverified listing|Hidden suspended listing/);
  });

  it("keeps exact addresses off public pages until a booking is confirmed", async () => {
    const r = await client().call(`/storage/${fx().slug}`);
    expect(r.status).toBe(200);
    expect(r.text).not.toContain("PRIVATE-STORE-ADDRESS");
    expect(r.text).not.toContain("PRIVATE-PROVIDER-ADDRESS");
  });

  it("puts only approximate locations on the search map", async () => {
    const r = await client().call("/search?q=lagos");
    expect(r.status).toBe(200);
    // Seeded exact coordinates (tests/e2e/seed.ts) must never reach the page; ~1 km roundings may.
    expect(r.text).not.toMatch(/3\.38912|6\.51734|3\.35147|6\.60183/);
    expect(r.text).toMatch(/3\.39|6\.52/);
  });

  it("exports a user's data without secrets", async () => {
    const r = await client(sessions().customer).call("/api/account/export");
    expect(r.status).toBe(200);
    expect(r.text).not.toMatch(/passwordHash|sessionVersion|authorizationCodeEncrypted|codeHash|accountNumberEncrypted/);
  });

  it("answers bad input with clean errors, never stack traces", async () => {
    const c = client(sessions().customer);
    const badJson = await c.call("/api/bookings", { raw: "{not json", headers: { "Content-Type": "application/json" } });
    expect(badJson.status).toBe(400);
    const badId = await c.call("/api/bookings/not-an-id/inventory", { body: { name: "Not my booking", category: "bags_suitcases", quantity: 1 } });
    expect(badId.status).toBe(404);
    for (const r of [badJson, badId]) expect(r.text).not.toMatch(/\bat \S+ \(|node_modules|MongoServerError/);
  });

  it("prices bookings on the server, ignoring prices sent by the client", async () => {
    const r = await client(sessions().customer).call("/api/bookings", {
      body: { listingId: fx().listingId, items: [{ planId: fx().suitcasePlan, quantity: 1 }], durationUnit: "monthly", durationCount: 1, startDate: lagosDay(3), acceptTerms: true, totalKobo: 100, pricing: { totalKobo: 100, commissionBps: 0 }, commissionBps: 0 },
    });
    expect(r.status).toBe(201);
    const b = await db.collection("bookings").findOne({ reference: r.json.reference });
    expect(b!.pricing).toMatchObject({ totalKobo: 1_000_000, commissionBps: 1500, commissionKobo: 150_000 });
    await client(sessions().customer).call(`/api/bookings/${r.json.bookingId}/cancel`, { body: {} });
  });
});

describe("machine endpoints", () => {
  it("accepts webhooks only with Paystack's signature", async () => {
    const body = JSON.stringify({ event: "charge.success", data: { id: 1, reference: "PAY-UNKNOWN", status: "success", amount: 100, currency: "NGN" } });
    const send = (sig?: string) => client().call("/api/webhooks/paystack", { raw: body, headers: { "Content-Type": "application/json", ...(sig ? { "x-paystack-signature": sig } : {}) }, origin: null });
    expect((await send()).status).toBe(401);
    expect((await send(createHmac("sha512", "wrong-secret").update(body).digest("hex"))).status).toBe(401);
    expect((await send(createHmac("sha512", ctx().paystackSecret).update(body).digest("hex"))).status).toBe(200);
  });

  it("runs cron jobs only with the cron secret", async () => {
    const run = (auth?: string) => client().call("/api/cron/expire-holds", { headers: auth ? { Authorization: auth } : {} });
    expect((await run()).status).toBe(401);
    expect((await run("Bearer wrong")).status).toBe(401);
    expect((await run(`Bearer ${ctx().cronSecret}`)).status).toBe(200);
  });
});
