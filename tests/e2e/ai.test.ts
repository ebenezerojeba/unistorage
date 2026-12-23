/**
 * AI features over real HTTP against the production build, with a local
 * stand-in for OpenAI. Checks access control, the guardrails end to end,
 * and that the photo flow can't bypass confirmation or booked capacity.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { client, ctx } from "./http";

const control = (path: string, body?: unknown) =>
  fetch(ctx().openaiControlUrl + path, { method: body === undefined && path === "/__requests" ? "GET" : "POST", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }).then((r) => r.json());
const fx = () => ctx().fixtures;
const sessions = () => ctx().sessions;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const ask = { messages: [{ role: "user", content: "Storage near UNILAG for 1 suitcase" }] };

async function upload(session: string | undefined, path: string, files: { name: string; data: Buffer; type: string }[]) {
  const fd = new FormData();
  for (const f of files) fd.append("photos", new Blob([new Uint8Array(f.data)], { type: f.type }), f.name);
  const res = await fetch(ctx().baseUrl + path, { method: "POST", body: fd, headers: { Origin: ctx().baseUrl, ...(session ? { Cookie: `ss_session=${session}` } : {}) } });
  return { status: res.status, json: await res.json().catch(() => undefined) };
}

describe("AI features over HTTP", () => {
  beforeEach(async () => {
    await control("/__reset", {});
  });

  it("requires the right signed-in role for every AI endpoint", async () => {
    const anon = client();
    expect((await anon.call("/api/ai/assistant", { body: ask })).status).toBe(401);
    expect((await client(sessions().customer).call("/api/provider/ai/assistant", { body: ask })).status).toBe(403);
    expect((await client(sessions().customer).call("/api/admin/ai/briefing", { body: {} })).status).toBe(403);
    expect((await client(sessions().providerA).call("/api/admin/ai/settings", { method: "PATCH", body: { enabled: false } })).status).toBe(403);
    expect((await upload(sessions().providerA, `/api/bookings/${fx().bookingId}/inventory/recognize`, [{ name: "a.png", data: PNG, type: "image/png" }])).status).toBe(403);
    expect((await upload(sessions().other, `/api/bookings/${fx().bookingId}/inventory/recognize`, [{ name: "a.png", data: PNG, type: "image/png" }])).status).toBe(404);
    // Cross-site requests are refused before any AI work.
    expect((await client(sessions().customer).call("/api/ai/assistant", { body: ask, origin: "https://evil.example" })).status).toBe(403);
    expect(await control("/__requests")).toEqual([]);
  });

  it("answers with verified listings only, through the real search and quote services", async () => {
    await control("/__queue", [
      { kind: "tools", calls: [{ name: "find_storage", args: { location: "UNILAG", state: null, category: null, units: 1, startDate: null, durationUnit: "monthly", durationCount: 1, maxPriceNaira: null, needsPickup: false, spaceType: null, keywords: null } }] },
      {
        kind: "final",
        json: {
          reply: "I found secure storage near UNILAG. It's only ₦1,000 this week!",
          recommendations: [{ listingId: fx().listingId, why: "Near UNILAG with space." }, { listingId: "65a1b2c3d4e5f6a7b8c9d0e1", why: "Made up." }],
          followUpQuestion: null,
        },
      },
    ]);
    const res = await client(sessions().customer).call("/api/ai/assistant", { body: ask });
    expect(res.status).toBe(200);
    expect(res.json.recommendations.map((r: { listingId: string }) => r.listingId)).toEqual([fx().listingId]);
    expect(res.json.recommendations[0].slug).toBe(fx().slug);
    expect(res.json.reply).not.toContain("1,000");
    const sent = (await control("/__requests")) as { store: boolean; input: { type?: string; output?: string }[] }[];
    expect(sent).toHaveLength(2);
    expect(sent[0]!.store).toBe(false);
    const toolOutput = sent[1]!.input.find((i) => i.type === "function_call_output")!.output!;
    for (const hidden of fx().hiddenSlugs) expect(toolOutput).not.toContain(hidden);
    expect(toolOutput).not.toContain("PRIVATE-STORE-ADDRESS"); // street addresses are shared only after booking
  });

  it("keeps the provider assistant inside the provider's own dashboard", async () => {
    await control("/__queue", [
      { kind: "tools", calls: [{ name: "bookings_overview", args: { status: null } }] },
      { kind: "final", json: { reply: "You have bookings.", links: [{ label: "Bookings", href: "/provider/bookings" }, { label: "x", href: "//evil.example/provider" }] } },
    ]);
    const res = await client(sessions().providerB).call("/api/provider/ai/assistant", { body: { messages: [{ role: "user", content: "my bookings?" }] } });
    expect(res.status).toBe(200);
    expect(res.json.links).toEqual([{ label: "Bookings", href: "/provider/bookings" }]);
    const sent = (await control("/__requests")) as { input: { type?: string; output?: string }[] }[];
    expect(sent[1]!.input.find((i) => i.type === "function_call_output")!.output).not.toContain("BK-E2E00001"); // provider A's booking
  });

  it("drafts items from a photo, then saving needs confirmation and still respects booked capacity", async () => {
    await control("/__queue", [{ kind: "final", json: { items: [{ name: "Red travel bag", category: "bags_suitcases", quantity: 1, description: "Red", estimatedSize: null, fragile: false, confidence: "high" }], notes: null } }]);
    const draft = await upload(sessions().customer, `/api/bookings/${fx().bookingId}/inventory/recognize`, [{ name: "bag.png", data: PNG, type: "image/png" }]);
    expect(draft.status).toBe(200);
    expect(draft.json.items[0]).toMatchObject({ name: "Red travel bag", quantity: 1 });

    const c = client(sessions().customer);
    const items = draft.json.items.map((i: { name: string; category: string; quantity: number }) => ({ name: i.name, category: i.category, quantity: i.quantity }));
    const unconfirmed = await c.call(`/api/bookings/${fx().bookingId}/inventory/bulk`, { body: { aiAssisted: true, items } });
    expect(unconfirmed.status).toBe(422);
    expect(unconfirmed.json.error.details[0].path).toBe("confirmed");
    // The seeded booking's single unit is already in use: confirmation doesn't override capacity.
    const confirmed = await c.call(`/api/bookings/${fx().bookingId}/inventory/bulk`, { body: { aiAssisted: true, confirmed: true, items } });
    expect(confirmed.status).toBe(409);

    // A file that isn't an image never reaches the AI.
    await control("/__reset", {});
    const bad = await upload(sessions().customer, `/api/bookings/${fx().bookingId}/inventory/recognize`, [{ name: "x.png", data: Buffer.from("<script>alert(1)</script>"), type: "image/png" }]);
    expect(bad.status).toBe(400);
    expect(await control("/__requests")).toEqual([]);
  });

  it("lets an admin switch AI off and on, which hides it for everyone", async () => {
    const admin = client(sessions().admin);
    expect((await admin.call("/api/admin/ai/settings", { method: "PATCH", body: { enabled: false } })).status).toBe(200);
    const off = await client(sessions().customer).call("/api/ai/assistant", { body: ask });
    expect(off.status).toBe(503);
    expect(off.json.error.code).toBe("AI_UNAVAILABLE");
    expect((await admin.call("/api/admin/ai/settings", { method: "PATCH", body: { enabled: true } })).status).toBe(200);
  });

  it("returns a clean error when the AI provider fails", async () => {
    await control("/__queue", [{ kind: "http_error", status: 500 }, { kind: "http_error", status: 500 }]);
    const res = await client(sessions().customer).call("/api/ai/assistant", { body: ask });
    expect(res.status).toBe(502);
    expect(res.json.error.code).toBe("AI_ERROR");
    expect(res.text).not.toMatch(/stub error|stack|at \w+ \(/);
  });
});
