import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cloudinary", () => ({
  uploadBuffer: vi.fn(async () => ({ public_id: `storespace/test/${Math.random().toString(36).slice(2)}`, secure_url: "https://res.cloudinary.com/demo/image/upload/x.jpg" })),
  destroyAsset: vi.fn(async () => {}),
  privateDownloadUrl: vi.fn(() => "https://api.cloudinary.com/signed"),
}));

import { useDb } from "../helpers/db";
import { listingInput, locationInput, makeProvider, makeUser, planInput } from "../helpers/factories";
import { providerProfileSchema, bankDetailsSchema } from "@/modules/provider/schemas";
import { getProviderProfileForUser, addVerificationDocument, reviewProvider, setBankDetails, submitForVerification, upsertProviderProfile, verificationDocumentUrl } from "@/modules/provider/service";
import { ProviderProfile } from "@/modules/provider/model";
import { listingSchema, locationSchema, pricingPlanSchema } from "@/modules/storage/schemas";
import {
  addListingPhoto, createListing, createLocation, createPricingPlan, getPublicListing, reviewListing, submitListingForReview, updateListing,
} from "@/modules/storage/service";
import { StorageListing } from "@/modules/storage/model";
import { decrypt } from "@/lib/crypto";
import { AuditLog } from "@/modules/admin/model";

const file = { buffer: Buffer.from("x"), ext: "pdf", resourceType: "raw" as const, originalName: "id.pdf" };

describe("provider verification", () => {
  beforeAll(useDb);

  it("requires CAC details for business providers", () => {
    const base = { providerType: "business", displayName: "Acme Storage", phone: "08031234567", address: "1 Broad St", city: "Lagos", state: "Lagos" };
    expect(() => providerProfileSchema.parse(base)).toThrow(/business name|CAC/i);
    expect(providerProfileSchema.parse({ ...base, businessName: "Acme Ltd", cacNumber: "RC1234567" }).cacNumber).toBe("RC1234567");
  });

  it("walks draft -> pending -> approved, gated on documents and bank details", async () => {
    const { session } = await makeUser("provider");
    await upsertProviderProfile(session, providerProfileSchema.parse({ providerType: "individual", displayName: "Tunde Storage", phone: "08031234567", address: "1 Broad St", city: "Lagos", state: "Lagos" }));
    await expect(submitForVerification(session)).rejects.toThrow(/government id/);

    await addVerificationDocument(session, "government_id", file);
    await addVerificationDocument(session, "proof_of_address", file);
    await expect(submitForVerification(session)).rejects.toThrow(/bank details/);

    await setBankDetails(session, bankDetailsSchema.parse({ bankName: "GTBank", accountName: "Tunde A", accountNumber: "0123456789" }));
    const raw = await ProviderProfile.findOne({ user: session.id }).select("+bank").lean();
    expect(raw!.bank!.accountNumberEncrypted).not.toContain("0123456789");
    expect(decrypt(raw!.bank!.accountNumberEncrypted)).toBe("0123456789");
    expect(raw!.bank!.accountNumberLast4).toBe("6789");
    // Bank details and documents are hidden by default, and the safe view never carries ciphertext.
    const safe = await getProviderProfileForUser(session.id);
    expect(safe!.bank).toEqual(expect.objectContaining({ accountNumberLast4: "6789", bankName: "GTBank" }));
    expect(JSON.stringify(safe)).not.toContain(raw!.bank!.accountNumberEncrypted);
    expect(JSON.stringify(safe)).not.toContain("storespace/test/");
    expect((await ProviderProfile.findOne({ user: session.id }).lean())!.bank).toBeUndefined();

    const submitted = await submitForVerification(session);
    expect(submitted.status).toBe("pending");

    const { session: admin } = await makeUser("admin");
    await expect(reviewProvider(admin, submitted.id, "reject", "")).rejects.toThrow(/reason/);
    const approved = await reviewProvider(admin, submitted.id, "approve", "");
    expect(approved.status).toBe("approved");
    await expect(reviewProvider(admin, submitted.id, "approve", "")).rejects.toThrow(/Cannot approve/);
    expect(await AuditLog.countDocuments({ action: "provider.approve", entityId: submitted.id })).toBe(1);
  });

  it("audits every admin view of a private verification document", async () => {
    const { session } = await makeUser("provider");
    await upsertProviderProfile(session, providerProfileSchema.parse({ providerType: "individual", displayName: "Xavier Storage", phone: "08031234567", address: "1 Broad St", city: "Lagos", state: "Lagos" }));
    const doc = await addVerificationDocument(session, "government_id", file);
    const profile = await ProviderProfile.findOne({ user: session.id }).lean();
    const { session: admin } = await makeUser("admin");
    expect(await verificationDocumentUrl(admin, profile!._id.toString(), doc.id)).toContain("signed");
    expect(await AuditLog.countDocuments({ action: "provider.document_view" })).toBe(1);
  });
});

describe("locations, listings and moderation", () => {
  beforeAll(useDb);

  async function setupListing(providerStatus: "approved" | "draft" = "approved") {
    const p = await makeProvider(providerStatus);
    const loc = await createLocation(p.session, p.profile, locationSchema.parse(locationInput));
    const listing = await createListing(p.session, p.profile, listingSchema.parse(listingInput(loc.id)));
    return { ...p, loc, listing };
  }

  it("never lets a provider attach another provider's location", async () => {
    const a = await setupListing();
    const b = await makeProvider();
    await expect(createListing(b.session, b.profile, listingSchema.parse(listingInput(a.loc.id)))).rejects.toThrow(/your own/);
    await expect(updateListing(b.session, b.profile, a.listing.id, listingSchema.parse(listingInput(a.loc.id)))).rejects.toThrow(/not found/);
  });

  it("converts naira prices to kobo and maintains listing aggregates", async () => {
    const { session, profile, listing } = await setupListing();
    await createPricingPlan(session, profile, listing.id, pricingPlanSchema.parse(planInput));
    await createPricingPlan(session, profile, listing.id, pricingPlanSchema.parse({ ...planInput, name: "Carton", dailyPrice: "250.50", weeklyPrice: undefined, totalUnits: 10 }));
    const l = await StorageListing.findById(listing.id).lean();
    expect(l!.minDailyKobo).toBe(25_050);
    expect(l!.minWeeklyKobo).toBe(300_000);
    expect(l!.totalUnits).toBe(13);
    expect(() => pricingPlanSchema.parse({ ...planInput, dailyPrice: undefined, weeklyPrice: undefined, monthlyPrice: undefined })).toThrow(/at least one/);
  });

  it("requires photo, pricing and an approved provider before review, and only approved listings are public", async () => {
    const { session, profile, listing } = await setupListing();
    await expect(submitListingForReview(session, profile, listing.id)).rejects.toThrow(/photo.*pricing/);
    await addListingPhoto(session, profile, listing.id, { url: "https://res.cloudinary.com/x.jpg", publicId: "p1" });
    await createPricingPlan(session, profile, listing.id, pricingPlanSchema.parse(planInput));
    expect(await getPublicListing(listing.slug)).toBeNull(); // draft

    await submitListingForReview(session, profile, listing.id);
    expect(await getPublicListing(listing.slug)).toBeNull(); // pending

    const { session: admin } = await makeUser("admin");
    await reviewListing(admin, listing.id, "approve", "");
    const pub = await getPublicListing(listing.slug);
    expect(pub?.plans).toHaveLength(1);
    expect(pub?.plans[0]).not.toHaveProperty("reservationLock");

    // Editing published content sends it back to review and hides it.
    await updateListing(session, profile, listing.id, listingSchema.parse({ ...listingInput(listing.location.toString()), title: "Renamed suitcase storage" }));
    expect(await getPublicListing(listing.slug)).toBeNull();
  });

  it("blocks unverified providers from submitting and hides listings when a provider is suspended", async () => {
    const draft = await setupListing("draft");
    await expect(submitListingForReview(draft.session, draft.profile, draft.listing.id)).rejects.toThrow(/verified/);

    const { session, profile, listing } = await setupListing();
    await addListingPhoto(session, profile, listing.id, { url: "https://res.cloudinary.com/x.jpg", publicId: "p1" });
    await createPricingPlan(session, profile, listing.id, pricingPlanSchema.parse(planInput));
    await submitListingForReview(session, profile, listing.id);
    const { session: admin } = await makeUser("admin");
    await reviewListing(admin, listing.id, "approve", "");
    expect(await getPublicListing(listing.slug)).not.toBeNull();

    await reviewProvider(admin, profile._id.toString(), "suspend", "Fraud report under investigation");
    expect(await getPublicListing(listing.slug)).toBeNull();
    expect((await StorageListing.findById(listing.id).lean())!.status).toBe("suspended");
    // Reinstating the listing is refused while the provider is still suspended.
    await expect(reviewListing(admin, listing.id, "reinstate", "")).rejects.toThrow(/verified/);
  });
});
