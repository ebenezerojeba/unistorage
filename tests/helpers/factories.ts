import { hashPassword } from "@/modules/auth/password";
import { User } from "@/modules/user/model";
import { ProviderProfile } from "@/modules/provider/model";
import type { SessionUser } from "@/modules/auth/session";
import type { UserRole } from "@/modules/user/model";
import type { StorageCategory } from "@/modules/storage/constants";

let counter = 0;

export async function makeUser(role: UserRole = "customer", overrides: Partial<{ name: string; email: string }> = {}) {
  counter++;
  const user = await User.create({
    name: overrides.name ?? `Test ${role} ${counter}`,
    email: overrides.email ?? `${role}${counter}-${Date.now()}@example.com`,
    phone: "08031234567",
    passwordHash: await hashPassword("Str0ngPassword"),
    role,
    consent: { termsAcceptedAt: new Date() },
  });
  const session: SessionUser = { id: user.id, name: user.name, email: user.email, role };
  return { user, session };
}

/** A provider with an approved (or given-status) profile, documents and bank on file. */
export async function makeProvider(status: "draft" | "pending" | "approved" | "suspended" = "approved", providerType: "individual" | "business" = "individual") {
  const { user, session } = await makeUser("provider");
  const profile = await ProviderProfile.create({
    user: user._id,
    providerType,
    displayName: `Provider ${counter}`,
    phone: "08031234567",
    address: "12 Herbert Macaulay Way",
    city: "Lagos",
    state: "Lagos",
    status,
  });
  return { user, session, profile: profile.toObject() };
}

export const openingHours = [1, 2, 3, 4, 5].map((day) => ({ day, open: "08:00", close: "18:00", closed: false }));

export const locationInput = {
  name: "Yaba Store",
  addressLine: "5 Commercial Avenue",
  area: "Yaba",
  city: "Lagos",
  state: "Lagos",
  openingHours,
  securityFeatures: ["CCTV"],
  isActive: true,
};

export const listingInput = (location: string, pricingModel: "item" | "space" = "item") => ({
  location,
  title: "Secure suitcase storage near UNILAG",
  description: "A clean, dry, CCTV-monitored room for suitcases and boxes, 5 minutes from the UNILAG main gate.",
  categories: ["bags_suitcases"] as StorageCategory[],
  pricingModel,
  spaceType: pricingModel === "space" ? ("private" as const) : undefined,
  features: [],
  pickupAvailable: true,
});

export const planInput = {
  name: "Large suitcase",
  category: "bags_suitcases" as StorageCategory,
  totalUnits: 3,
  dailyPrice: 500 as number | undefined,
  weeklyPrice: 3000 as number | undefined,
  monthlyPrice: 10000 as number | undefined,
  isActive: true,
};

/**
 * An approved provider with an approved, publicly visible listing and one
 * pricing unit, built through the real services. Returns ids for tests.
 */
export async function makeLiveListing(opts: {
  location?: Partial<typeof locationInput> & { nearbyUniversity?: string };
  listing?: Partial<ReturnType<typeof listingInput>>;
  plan?: Partial<typeof planInput>;
  pricingModel?: "item" | "space";
  providerType?: "individual" | "business";
} = {}) {
  const { createListing, createLocation, createPricingPlan } = await import("@/modules/storage/service");
  const { listingSchema, locationSchema, pricingPlanSchema } = await import("@/modules/storage/schemas");
  const { StorageListing } = await import("@/modules/storage/model");
  const p = await makeProvider("approved", opts.providerType ?? "individual");
  const model = opts.pricingModel ?? "item";
  const loc = await createLocation(p.session, p.profile, locationSchema.parse({ ...locationInput, ...opts.location }));
  const listing = await createListing(p.session, p.profile, listingSchema.parse({ ...listingInput(loc.id, model), ...opts.listing }));
  const plan = await createPricingPlan(
    p.session,
    p.profile,
    listing.id,
    pricingPlanSchema.parse({ ...planInput, ...(model === "space" ? { areaSqm: 4, spaceType: "private" } : {}), ...opts.plan }),
  );
  await StorageListing.updateOne({ _id: listing._id }, { status: "approved", reviewedAt: new Date() });
  return { provider: p, location: loc, listing: (await StorageListing.findById(listing._id).lean())!, plan };
}
