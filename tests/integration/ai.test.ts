import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cloudinary", () => ({ uploadBuffer: vi.fn(), destroyAsset: vi.fn(async () => {}), privateDownloadUrl: vi.fn(() => "https://signed") }));

import { useDb } from "../helpers/db";
import { makeLiveListing, makeUser } from "../helpers/factories";
import { paidBooking } from "../helpers/bookings";
import { startOpenAiStub, type OpenAiStub } from "../helpers/openai-stub";
import { AppError } from "@/lib/errors";
import { addDays, addMonths, lagosToday, toDateOnly } from "@/modules/booking/dates";
import { BookingItem } from "@/modules/booking/model";
import { publicQuote } from "@/modules/booking/quote";
import { quoteSchema } from "@/modules/booking/schemas";
import { StorageListing } from "@/modules/storage/model";
import { InventoryRecord } from "@/modules/inventory/model";
import { declareItemsSchema } from "@/modules/inventory/schemas";
import { declareExpectedItems } from "@/modules/inventory/service";
import { Payment } from "@/modules/payment/model";
import { AuditLog } from "@/modules/admin/model";
import { setAiEnabled } from "@/modules/admin/settings";
import { AiInsightReport, AiUsage } from "@/modules/ai/model";
import { chatSchema, runStorageAssistant } from "@/modules/ai/assistant";
import { matchStorage, type MatchInput } from "@/modules/ai/matching";
import { recognizeItems } from "@/modules/ai/recognition";
import { draftListingDescription, runProviderAssistant } from "@/modules/ai/provider-assistant";
import { computeSignals, generateBriefing, reviewSignal } from "@/modules/ai/insights";
import { aiConfig, aiStatus, aiUsageSummary, photoRecognitionStatus } from "@/modules/ai/usage";

let stub: OpenAiStub;
const ask = (text: string) => chatSchema.parse({ messages: [{ role: "user", content: text }] });
const criteria = (over: Partial<MatchInput> = {}): MatchInput => ({
  location: null, state: null, category: null, units: 1, startDate: null, durationUnit: "monthly", durationCount: 1, maxPriceNaira: null, needsPickup: false, spaceType: null, keywords: null, ...over,
});
const code = async (p: Promise<unknown>) => p.then(() => "resolved", (e) => (e instanceof AppError ? e.code : String(e)));
// The smallest valid PNG: magic bytes are what the server checks.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const outputs = (body: { input: { type?: string; output?: string }[] }) => body.input.filter((i) => i.type === "function_call_output").map((i) => i.output!).join("\n");

describe("AI layer", () => {
  beforeAll(async () => {
    await useDb();
    stub = await startOpenAiStub();
  });
  afterAll(async () => {
    await stub.close();
  });
  beforeEach(() => {
    stub.reset();
    process.env.OPENAI_API_KEY = "sk-test-not-real";
    process.env.OPENAI_MODEL = "test-model";
    process.env.OPENAI_BASE_URL = stub.url;
    process.env.OPENAI_VISION_MODEL = "test-vision-model";
    delete process.env.OPENAI_VISION_API_KEY;
    delete process.env.OPENAI_VISION_BASE_URL;
    for (const k of ["AI_PRICE_INPUT_USD_PER_MTOK", "AI_PRICE_OUTPUT_USD_PER_MTOK", "AI_VISION_PRICE_INPUT_USD_PER_MTOK", "AI_VISION_PRICE_OUTPUT_USD_PER_MTOK", "AI_PROVIDER_NAME", "AI_VISION_PROVIDER_NAME"]) delete process.env[k];
    delete process.env.AI_DAILY_REQUESTS_PER_USER;
    delete process.env.AI_MONTHLY_TOKEN_BUDGET;
  });

  describe("availability and limits", () => {
    it("is off without credentials, and nothing is sent anywhere", async () => {
      delete process.env.OPENAI_API_KEY;
      const { session } = await makeUser();
      expect(await aiStatus()).toMatchObject({ available: false, reason: "not_configured" });
      expect(await code(runStorageAssistant(session, ask("hi")))).toBe("AI_UNAVAILABLE");
      expect(stub.requests).toHaveLength(0);
    });

    it("can be switched off by an admin (audited)", async () => {
      const admin = await makeUser("admin");
      const { session } = await makeUser();
      await setAiEnabled(admin.session, false);
      expect(await code(runStorageAssistant(session, ask("hi")))).toBe("AI_UNAVAILABLE");
      expect(await AuditLog.countDocuments({ action: "settings.ai_disabled" })).toBe(1);
      await setAiEnabled(admin.session, true);
      expect((await aiStatus()).available).toBe(true);
    });

    it("enforces the per-user daily limit", async () => {
      process.env.AI_DAILY_REQUESTS_PER_USER = "2";
      const { session } = await makeUser();
      const final = { kind: "final" as const, json: { reply: "Hello", recommendations: [], followUpQuestion: null } };
      stub.queue(final, final);
      await runStorageAssistant(session, ask("one"));
      await runStorageAssistant(session, ask("two"));
      expect(await code(runStorageAssistant(session, ask("three")))).toBe("RATE_LIMITED");
      expect(stub.requests).toHaveLength(2);
    });

    it("pauses everyone once the monthly token budget is spent", async () => {
      process.env.AI_MONTHLY_TOKEN_BUDGET = "1000";
      const { user, session } = await makeUser();
      await AiUsage.create({ user: user._id, role: "customer", feature: "storage_assistant", model: "m", inputTokens: 900, outputTokens: 200, outcome: "ok" });
      expect(await aiStatus()).toMatchObject({ available: false, reason: "budget" });
      expect(await code(runStorageAssistant(session, ask("hi")))).toBe("AI_UNAVAILABLE");
    });
  });

  describe("deterministic matching", () => {
    it("returns only approved listings with enough free units for the whole period", async () => {
      const free = await makeLiveListing({ location: { area: "Akoka", nearbyUniversity: "UNILAG" } });
      const busyLater = await makeLiveListing({ location: { area: "Akoka" } });
      const hidden = await makeLiveListing({ location: { area: "Akoka" } });
      await StorageListing.updateOne({ _id: hidden.listing._id }, { status: "pending_review" });
      // All 3 units of busyLater are taken from next month on.
      const later = addMonths(lagosToday(), 1);
      await BookingItem.create({
        booking: free.listing._id, listing: busyLater.listing._id, pricingPlan: busyLater.plan._id,
        planSnapshot: { name: "x", kind: "item", category: "bags_suitcases", unitPriceKobo: 1 }, quantity: 3, lineTotalKobo: 3,
        startDate: later, endDate: addDays(later, 60), reservationState: "reserved",
      });

      const oneMonth = await matchStorage(criteria({ location: "Akoka", units: 2 }));
      expect(oneMonth.listings.map((l) => l.listingId).sort()).toEqual([free.listing._id.toString(), busyLater.listing._id.toString()].sort());
      const threeMonths = await matchStorage(criteria({ location: "Akoka", units: 2, durationCount: 3 }));
      expect(threeMonths.listings.map((l) => l.listingId)).toEqual([free.listing._id.toString()]);
      expect(threeMonths.listings[0]!.reasons.join(" ")).toMatch(/Akoka|units free/);
    });
  });

  describe("customer storage assistant", () => {
    it("shows only listings our tools returned, and removes prices it made up", async () => {
      const live = await makeLiveListing({ location: { area: "Yaba" } });
      const notReturned = await makeLiveListing({ location: { area: "Ikeja", name: "Ikeja Hub" } }); // real and approved, but no tool returned it
      const id = live.listing._id.toString();
      const { session } = await makeUser();
      stub.queue(
        { kind: "tools", calls: [{ name: "find_storage", args: criteria({ location: "Yaba", units: 1 }) }] },
        {
          kind: "final",
          json: {
            reply: "Yaba Store has space from ₦10,000 a month. With my special code it's ₦7,500!",
            recommendations: [
              { listingId: id, why: "Close to you, ₦9,999 total." },
              { listingId: "65a1b2c3d4e5f6a7b8c9d0e1", why: "A great invented option." },
              { listingId: notReturned.listing._id.toString(), why: "Also nice." },
            ],
            followUpQuestion: "How many suitcases?",
          },
        },
      );
      const res = await runStorageAssistant(session, ask("Storage in Yaba for a month"));
      expect(res.recommendations.map((r) => r.listingId)).toEqual([id]);
      expect(res.recommendations[0]).toMatchObject({ title: live.listing.title, fromPrice: "from ₦10,000 a month" });
      expect(res.recommendations[0]!.why).not.toContain("9,999");
      expect(res.reply).toContain("₦10,000");
      expect(res.reply).not.toContain("7,500");

      // What we sent: no stored conversation, strict tools, and the tool result fed back.
      expect(stub.requests[0]).toMatchObject({ store: false, model: "test-model" });
      expect(stub.requests[0].tools.map((t: { name: string; strict: boolean }) => [t.name, t.strict])).toEqual([["find_storage", true], ["get_listing_units", true], ["get_quote", true]]);
      expect(stub.requests[0].tools.map((t: { name: string }) => t.name)).not.toContain("create_booking");
      expect(outputs(stub.requests[1])).toContain(id);

      const usage = await AiUsage.findOne({ feature: "storage_assistant" }).lean();
      expect(usage).toMatchObject({ outcome: "ok", steps: 2, inputTokens: 240, guardrails: { droppedListings: 2, redactedAmounts: 2 } });
    });

    it("prices with the same server quote as checkout and links to checkout without booking", async () => {
      const live = await makeLiveListing();
      const { session } = await makeUser();
      const start = toDateOnly(addDays(lagosToday(), 3));
      const args = { listingId: live.listing._id.toString(), items: [{ planId: live.plan.id, quantity: 2 }], durationUnit: "monthly", durationCount: 2, startDate: start, fulfilment: "pickup", returnDelivery: false };
      const expected = await publicQuote(quoteSchema.parse({ ...args, billingMode: "upfront" }));
      stub.queue({ kind: "tools", calls: [{ name: "get_quote", args }] }, (body) => {
        const total = JSON.parse(outputs(body)).total as string;
        return { kind: "final", json: { reply: `That comes to ${total}, including pickup.`, recommendations: [{ listingId: args.listingId, why: "Fits." }], followUpQuestion: null } };
      });
      const res = await runStorageAssistant(session, ask("price 2 suitcases for 2 months with pickup"));
      expect(res.quotes).toHaveLength(1);
      expect(res.quotes[0]!.total).toBe(`₦${(expected.totalKobo / 100).toLocaleString("en-NG")}`);
      expect(res.reply).toContain(res.quotes[0]!.total);
      expect(res.quotes[0]!.checkoutUrl).toMatch(/^\/checkout\?listing=/);
      expect(await BookingItem.countDocuments({})).toBe(0); // nothing held or reserved
    });

    it("hands bad tool arguments back to the model as an error instead of running them", async () => {
      const { session } = await makeUser();
      stub.queue({ kind: "tools", calls: [{ name: "get_listing_units", args: { listingId: "{$ne:null}", startDate: null, durationUnit: "monthly", durationCount: 1 } }] }, { kind: "final", json: { reply: "Sorry, I couldn't find that.", recommendations: [], followUpQuestion: null } });
      const res = await runStorageAssistant(session, ask("units of listing x"));
      expect(res.reply).toContain("couldn't");
      expect(outputs(stub.requests[1])).toContain("Invalid arguments");
    });

    it("fails cleanly on malformed or refused output, and logs it", async () => {
      const { session } = await makeUser();
      stub.queue({ kind: "raw_text", text: "Sure! Here are some listings: ..." });
      expect(await code(runStorageAssistant(session, ask("hi")))).toBe("AI_ERROR");
      stub.queue({ kind: "final", json: { reply: "x", recommendations: "none" } });
      expect(await code(runStorageAssistant(session, ask("hi")))).toBe("AI_ERROR");
      stub.queue({ kind: "refusal" });
      expect(await code(runStorageAssistant(session, ask("hi")))).toBe("AI_ERROR");
      expect((await AiUsage.find({}).lean()).map((u) => u.outcome).sort()).toEqual(["invalid_output", "invalid_output", "refused"]);
    });
  });

  describe("provider assistant", () => {
    it("only ever sees the signed-in provider's data, without customer contact details", async () => {
      const mine = await makeLiveListing();
      const theirs = await makeLiveListing();
      const customer = await makeUser("customer", { name: "Ngozi Secretname", email: "ngozi.secret@example.com" });
      const a = await paidBooking(mine, customer.session);
      const b = await paidBooking(theirs, customer.session);
      stub.queue(
        { kind: "tools", calls: [{ name: "bookings_overview", args: { status: null } }, { name: "inventory_overview", args: {} }, { name: "earnings_summary", args: {} }, { name: "listings_overview", args: {} }] },
        {
          kind: "final",
          json: {
            reply: "You have one booking starting today, worth ₦17,000 to you. Expect a ₦50,000 bonus.",
            links: [{ label: "Bookings", href: "/provider/bookings" }, { label: "Steal", href: "https://evil.example" }, { label: "Admin", href: "/admin/users" }],
          },
        },
      );
      const res = await runProviderAssistant(mine.provider.session, mine.provider.profile._id, ask("what's coming up?"));
      const sent = outputs(stub.requests[1]);
      expect(sent).toContain(a.booking.reference);
      expect(sent).not.toContain(b.booking.reference);
      for (const secret of ["Ngozi", "ngozi.secret@example.com", "08031234567", "Akoka Road"]) expect(sent).not.toContain(secret);
      // Tool definitions accept no provider id at all.
      expect(JSON.stringify(stub.requests[0].tools)).not.toMatch(/provider_?id/i);
      expect(res.links).toEqual([{ label: "Bookings", href: "/provider/bookings" }]);
      expect(res.reply).toContain("₦17,000");
      expect(res.reply).not.toContain("50,000");
    });

    it("drafts a description for the provider's own listing only, without prices", async () => {
      const mine = await makeLiveListing();
      const theirs = await makeLiveListing();
      expect(await code(draftListingDescription(mine.provider.session, mine.provider.profile._id, theirs.listing._id.toString()))).toBe("NOT_FOUND");
      expect(stub.requests).toHaveLength(0);
      stub.queue({ kind: "final", json: { description: "A clean, dry room near the main gate. Only ₦500 a day for a suitcase." } });
      const res = await draftListingDescription(mine.provider.session, mine.provider.profile._id, mine.listing._id.toString());
      expect(res.description).not.toMatch(/₦|500/);
      expect((await StorageListing.findById(mine.listing._id).lean())!.description).toBe(mine.listing.description); // nothing saved
    });
  });

  describe("item recognition", () => {
    it("drafts items from photos without saving anything, and the customer must confirm to save", async () => {
      const live = await makeLiveListing();
      const { session } = await makeUser();
      const { booking } = await paidBooking(live, session);
      const photo = new File([PNG], "x.png", { type: "image/png" });
      stub.queue({
        kind: "final",
        json: {
          items: [
            { name: "Black hard-shell suitcase", category: "bags_suitcases", quantity: 2, description: "Black", estimatedSize: "about 70 cm", fragile: false, confidence: "high" },
            { name: "x", category: "mixed", quantity: 1, description: null, estimatedSize: null, fragile: false, confidence: "low" },
          ],
          notes: null,
        },
      });
      const draft = await recognizeItems(session, booking._id.toString(), [photo]);
      expect(draft.items).toEqual([expect.objectContaining({ name: "Black hard-shell suitcase", quantity: 2, description: expect.stringContaining("AI estimate, not measured") })]);
      expect(stub.requests[0].model).toBe("test-vision-model");
      expect(stub.requests[0].input[0].content[1]).toMatchObject({ type: "input_image", image_url: expect.stringMatching(/^data:image\/png;base64,/) });
      expect(await InventoryRecord.countDocuments({})).toBe(0);

      const unconfirmed = declareItemsSchema.safeParse({ aiAssisted: true, items: draft.items.map((i) => ({ ...i, description: i.description ?? undefined })) });
      expect(unconfirmed.success).toBe(false);
      const ok = declareItemsSchema.parse({ aiAssisted: true, confirmed: true, items: draft.items.map((i) => ({ ...i, description: i.description ?? undefined })) });
      await declareExpectedItems(session, booking._id.toString(), ok.items, { aiAssisted: ok.aiAssisted });
      const rec = await InventoryRecord.findOne({ booking: booking._id }).lean();
      expect(rec).toMatchObject({ status: "expected", aiAssisted: true, quantity: 2 });
      expect(rec!.history[0]!.note).toMatch(/AI photo description they checked/);
    });

    it("stays off on a non-OpenAI provider until a vision model is named, and falls back to OPENAI_MODEL on OpenAI", async () => {
      const live = await makeLiveListing();
      const { session } = await makeUser();
      const { booking } = await paidBooking(live, session);
      const photo = new File([PNG], "x.png", { type: "image/png" });
      delete process.env.OPENAI_VISION_MODEL;
      expect((await aiStatus()).available).toBe(true);
      expect(await photoRecognitionStatus()).toMatchObject({ available: false, reason: "not_configured" });
      expect(await code(recognizeItems(session, booking._id.toString(), [photo]))).toBe("AI_UNAVAILABLE");
      expect(stub.requests).toHaveLength(0);
      delete process.env.OPENAI_BASE_URL;
      expect((await photoRecognitionStatus()).available).toBe(true);
    });

    it("can send photos to a separate vision provider with its own key, while chat stays on the main one", async () => {
      const visionStub = await startOpenAiStub();
      try {
        const live = await makeLiveListing();
        const { session } = await makeUser();
        const { booking } = await paidBooking(live, session);
        const photo = new File([PNG], "x.png", { type: "image/png" });

        process.env.OPENAI_VISION_API_KEY = "sk-vision-not-real";
        process.env.OPENAI_VISION_BASE_URL = visionStub.url;
        delete process.env.OPENAI_VISION_MODEL;
        // A separate key needs its own model: nothing is borrowed from the main settings.
        expect(await photoRecognitionStatus()).toMatchObject({ available: false });
        process.env.OPENAI_VISION_MODEL = "vision-only-model";
        expect((await photoRecognitionStatus()).available).toBe(true);

        visionStub.queue({ kind: "final", json: { items: [{ name: "Blue plastic box", category: "boxes_cartons", quantity: 1, description: null, estimatedSize: null, fragile: false, confidence: "medium" }], notes: null } });
        stub.queue({ kind: "final", json: { reply: "Hello", recommendations: [], followUpQuestion: null } });
        const draft = await recognizeItems(session, booking._id.toString(), [photo]);
        await runStorageAssistant(session, ask("hi"));

        expect(draft.items[0]).toMatchObject({ name: "Blue plastic box" });
        expect(visionStub.requests.map((r) => r.model)).toEqual(["vision-only-model"]);
        expect(visionStub.keys).toEqual(["sk-vision-not-real"]);
        expect(stub.requests.map((r) => r.model)).toEqual(["test-model"]);
        expect(stub.keys).toEqual(["sk-test-not-real"]);
        expect(await AiUsage.findOne({ feature: "item_recognition" }).lean()).toMatchObject({ model: "vision-only-model", outcome: "ok" });

        // Cost: photo rows use the vision prices; until they're set the total isn't guessed.
        process.env.AI_PRICE_INPUT_USD_PER_MTOK = "1";
        process.env.AI_PRICE_OUTPUT_USD_PER_MTOK = "2";
        expect((await aiUsageSummary()).monthCostMicroUsd).toBeUndefined();
        process.env.AI_VISION_PRICE_INPUT_USD_PER_MTOK = "10";
        process.env.AI_VISION_PRICE_OUTPUT_USD_PER_MTOK = "20";
        const summary = await aiUsageSummary();
        // The stub reports 120 input and 40 output tokens per call.
        expect(summary.rows.find((r) => r.feature === "item_recognition")!.costMicroUsd).toBe(Math.round((120 * 10_000_000 + 40 * 20_000_000) / 1_000_000));
        expect(summary.rows.find((r) => r.feature === "storage_assistant")!.costMicroUsd).toBe(Math.round((120 * 1_000_000 + 40 * 2_000_000) / 1_000_000));
        expect(summary.monthCostMicroUsd).toBe(2000 + 200);
        expect(summary.visionModel).toBe("vision-only-model");

        // The privacy policy names where each kind of request goes.
        process.env.AI_PROVIDER_NAME = "Groq";
        expect(aiConfig.providerName).toBe("Groq");
        expect(aiConfig.visionProviderName).toBe("OpenAI");
      } finally {
        await visionStub.close();
      }
    });

    it("checks the booking and the files before calling the AI", async () => {
      const live = await makeLiveListing();
      const owner = await makeUser();
      const other = await makeUser();
      const { booking } = await paidBooking(live, owner.session);
      const photo = new File([PNG], "x.png", { type: "image/png" });
      expect(await code(recognizeItems(other.session, booking._id.toString(), [photo]))).toBe("NOT_FOUND");
      expect(await code(recognizeItems(owner.session, booking._id.toString(), [new File([Buffer.from("%PDF-1.4 not an image at all")], "x.png")]))).toBe("BAD_REQUEST");
      expect(await code(recognizeItems(owner.session, booking._id.toString(), [photo, photo, photo, photo]))).toBe("BAD_REQUEST");
      expect(stub.requests).toHaveLength(0);
    });
  });

  describe("admin insights", () => {
    it("flags issues by rule, records reviews, and briefs without personal data", async () => {
      const admin = await makeUser("admin");
      const live = await makeLiveListing();
      const customer = await makeUser("customer", { email: "private.person@example.com" });
      const { booking } = await paidBooking(live, customer.session);
      await Payment.create({
        reference: "PAY-REVIEW1", booking: booking._id, customer: customer.user._id, provider: live.provider.profile._id, purpose: "booking",
        amountKobo: 500_000, storageAmountKobo: 500_000, logisticsAmountKobo: 0, commissionBps: 1500, commissionKobo: 75_000, providerEarningKobo: 425_000,
        status: "success", requiresManualReview: true, reviewReason: "Amount mismatch",
      });

      const signals = await computeSignals();
      const s = signals.find((x) => x.key === "payments_need_review")!;
      expect(s).toMatchObject({ severity: "high", count: 1 });
      expect(s.items[0]!.label).toContain("PAY-REVIEW1");

      stub.queue({ kind: "final", json: { headline: "One payment needs review.", summary: "Refunds total ₦1,234,567. Check payments.", priorities: [{ signalKey: "payments_need_review", why: "Money at stake." }, { signalKey: "suspend_user_x", why: "Invented." }] } });
      const report = await generateBriefing(admin.session, { payments: 1 });
      const sent = JSON.stringify(stub.requests[0].input);
      for (const secret of ["PAY-REVIEW1", "private.person@example.com", customer.user.name, booking.reference]) expect(sent).not.toContain(secret);
      expect(report.priorities.map((p: { signalKey: string }) => p.signalKey)).toEqual(["payments_need_review"]);
      expect(report.summary).not.toContain("1,234,567");
      expect(await AiInsightReport.countDocuments()).toBe(1);
      expect(await AuditLog.countDocuments({ action: "ai.briefing_generated" })).toBe(1);

      await reviewSignal(admin.session, { key: s.key, fingerprint: s.fingerprint, reason: "Checked with Paystack, refunding the difference" });
      expect((await computeSignals()).find((x) => x.key === s.key)!.reviewed).toMatchObject({ note: expect.stringContaining("Paystack") });
      expect(await AuditLog.countDocuments({ action: "ai.signal_reviewed" })).toBe(1);
      // Advisory only: the payment itself is untouched.
      expect((await Payment.findOne({ reference: "PAY-REVIEW1" }).lean())!.requiresManualReview).toBe(true);
    });
  });
});
