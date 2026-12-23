import "server-only";
import type { ClientSession, Types } from "mongoose";
import { connectDB, withTransaction } from "@/lib/db";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { randomToken } from "@/lib/crypto";
import { slugify } from "@/lib/utils";
import { destroyAsset } from "@/lib/cloudinary";
import { audit } from "@/modules/admin/audit";
import { notify, notifyAdmins } from "@/modules/notification/service";
import { ProviderProfile, type ProviderProfileAttrs } from "@/modules/provider/model";
import type { SessionUser } from "@/modules/auth/session";
import { PricingPlan, StorageListing, StorageLocation } from "./model";
import type { z } from "zod";
import type { listingSchema, locationSchema, pricingPlanSchema } from "./schemas";

type Provider = Pick<ProviderProfileAttrs, "providerType" | "status"> & { _id: Types.ObjectId; user: Types.ObjectId };

const MAX_PHOTOS = 10;

// ================================================================ Locations

function locationDoc(input: z.output<typeof locationSchema>) {
  return {
    name: input.name,
    addressLine: input.addressLine,
    area: input.area,
    city: input.city,
    state: input.state,
    landmark: input.landmark || undefined,
    nearbyUniversity: input.nearbyUniversity || undefined,
    geo: input.latitude != null && input.longitude != null ? { type: "Point" as const, coordinates: [input.longitude, input.latitude] } : undefined,
    openingHours: input.openingHours,
    securityFeatures: input.securityFeatures,
    isActive: input.isActive,
  };
}

export async function listLocations(providerId: Types.ObjectId | string) {
  await connectDB();
  return StorageLocation.find({ provider: providerId }).sort({ createdAt: -1 }).lean();
}

export async function getOwnLocation(providerId: Types.ObjectId | string, locationId: string) {
  await connectDB();
  const loc = await StorageLocation.findOne({ _id: locationId, provider: providerId }).lean();
  if (!loc) throw notFound("Location not found");
  return loc;
}

export async function createLocation(user: SessionUser, provider: Provider, input: z.output<typeof locationSchema>) {
  await connectDB();
  if ((await StorageLocation.countDocuments({ provider: provider._id })) >= 25) throw badRequest("You can add at most 25 locations");
  const loc = await StorageLocation.create({ provider: provider._id, ...locationDoc(input) });
  await audit({ id: user.id, role: "provider" }, "location.create", { type: "StorageLocation", id: loc.id }, loc.name);
  return loc;
}

export async function updateLocation(user: SessionUser, provider: Provider, locationId: string, input: z.output<typeof locationSchema>) {
  return withTransaction(async (session) => {
    const loc = await StorageLocation.findOne({ _id: locationId, provider: provider._id }).session(session);
    if (!loc) throw notFound("Location not found");
    loc.set(locationDoc(input));
    await loc.save({ session });
    // Keep denormalized search fields on listings in sync.
    await StorageListing.updateMany(
      { location: loc._id },
      { searchCity: input.city.toLowerCase(), searchArea: input.area.toLowerCase(), searchState: input.state.toLowerCase() },
      { session },
    );
    await audit({ id: user.id, role: "provider" }, "location.update", { type: "StorageLocation", id: loc.id }, undefined, undefined, session);
    return loc;
  });
}

// ================================================================ Listings

async function uniqueSlug(title: string) {
  const base = slugify(title) || "storage";
  for (let i = 0; i < 5; i++) {
    const slug = `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 4) || i}`;
    if (!(await StorageListing.exists({ slug }))) return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function listOwnListings(providerId: Types.ObjectId | string) {
  await connectDB();
  return StorageListing.find({ provider: providerId, status: { $ne: "archived" } })
    .sort({ updatedAt: -1 })
    .populate("location", "name area city")
    .lean();
}

export async function getOwnListing(providerId: Types.ObjectId | string, listingId: string) {
  await connectDB();
  const listing = await StorageListing.findOne({ _id: listingId, provider: providerId }).populate("location").lean();
  if (!listing) throw notFound("Listing not found");
  const plans = await PricingPlan.find({ listing: listing._id }).sort({ isActive: -1, createdAt: 1 }).lean();
  return { listing, plans };
}

export async function createListing(user: SessionUser, provider: Provider, input: z.output<typeof listingSchema>) {
  await connectDB();
  const location = await StorageLocation.findOne({ _id: input.location, provider: provider._id }).lean();
  if (!location) throw badRequest("Choose one of your own storage locations");
  const listing = await StorageListing.create({
    provider: provider._id,
    location: location._id,
    title: input.title,
    slug: await uniqueSlug(input.title),
    description: input.description,
    categories: input.categories,
    pricingModel: input.pricingModel,
    spaceType: input.pricingModel === "space" ? input.spaceType : undefined,
    totalAreaSqm: input.totalAreaSqm,
    totalVolumeCbm: input.totalVolumeCbm,
    features: input.features,
    rules: input.rules || undefined,
    pickupAvailable: input.pickupAvailable,
    status: "draft",
    searchCity: location.city.toLowerCase(),
    searchArea: location.area.toLowerCase(),
    searchState: location.state.toLowerCase(),
    providerType: provider.providerType,
  });
  await audit({ id: user.id, role: "provider" }, "listing.create", { type: "StorageListing", id: listing.id }, listing.title);
  return listing;
}

/** Edits to customer-facing content of a published listing send it back for review. */
export async function updateListing(user: SessionUser, provider: Provider, listingId: string, input: z.output<typeof listingSchema>) {
  await connectDB();
  const listing = await StorageListing.findOne({ _id: listingId, provider: provider._id });
  if (!listing) throw notFound("Listing not found");
  if (["suspended", "archived"].includes(listing.status)) throw conflict(`This listing is ${listing.status} and can't be edited`);
  if (listing.pricingModel !== input.pricingModel && (await PricingPlan.exists({ listing: listing._id }))) {
    throw conflict("Remove the existing pricing units before switching between item-based and space-based pricing");
  }
  const location = await StorageLocation.findOne({ _id: input.location, provider: provider._id }).lean();
  if (!location) throw badRequest("Choose one of your own storage locations");

  const contentChanged =
    listing.title !== input.title ||
    listing.description !== input.description ||
    listing.location.toString() !== input.location ||
    (listing.rules ?? "") !== (input.rules ?? "");
  listing.set({
    location: location._id,
    title: input.title,
    description: input.description,
    categories: input.categories,
    pricingModel: input.pricingModel,
    spaceType: input.pricingModel === "space" ? input.spaceType : undefined,
    totalAreaSqm: input.totalAreaSqm,
    totalVolumeCbm: input.totalVolumeCbm,
    features: input.features,
    rules: input.rules || undefined,
    pickupAvailable: input.pickupAvailable,
    searchCity: location.city.toLowerCase(),
    searchArea: location.area.toLowerCase(),
    searchState: location.state.toLowerCase(),
  });
  if (listing.status === "approved" && contentChanged) {
    listing.status = "pending_review";
    listing.submittedAt = new Date();
  }
  await listing.save();
  await audit({ id: user.id, role: "provider" }, "listing.update", { type: "StorageListing", id: listing.id }, contentChanged ? "content changed" : undefined);
  if (listing.status === "pending_review" && contentChanged) {
    await notifyAdmins({ type: "listing.pending", title: "Listing changed: review needed", body: `"${listing.title}" was edited and needs re-approval.`, link: `/admin/listings?status=pending_review` });
  }
  return listing;
}

export async function addListingPhoto(user: SessionUser, provider: Provider, listingId: string, photo: { url: string; publicId: string }) {
  await connectDB();
  const updated = await StorageListing.findOneAndUpdate(
    { _id: listingId, provider: provider._id, [`photos.${MAX_PHOTOS - 1}`]: { $exists: false }, status: { $nin: ["archived", "suspended"] } },
    { $push: { photos: photo } },
    { returnDocument: "after" },
  );
  if (!updated) {
    await destroyAsset(photo.publicId).catch(() => {});
    throw badRequest(`Listings can have at most ${MAX_PHOTOS} photos`);
  }
  await audit({ id: user.id, role: "provider" }, "listing.photo_add", { type: "StorageListing", id: listingId });
  return updated.photos;
}

export async function removeListingPhoto(user: SessionUser, provider: Provider, listingId: string, publicId: string) {
  await connectDB();
  const updated = await StorageListing.findOneAndUpdate({ _id: listingId, provider: provider._id }, { $pull: { photos: { publicId } } }, { returnDocument: "after" });
  if (!updated) throw notFound("Listing not found");
  await destroyAsset(publicId).catch((err) => console.error("[cloudinary] destroy failed", err));
  await audit({ id: user.id, role: "provider" }, "listing.photo_remove", { type: "StorageListing", id: listingId });
  return updated.photos;
}

export async function submitListingForReview(user: SessionUser, provider: Provider, listingId: string) {
  await connectDB();
  if (provider.status !== "approved") throw forbidden("Your provider account must be verified before listings can be published");
  const listing = await StorageListing.findOne({ _id: listingId, provider: provider._id });
  if (!listing) throw notFound("Listing not found");
  if (!["draft", "rejected"].includes(listing.status)) throw conflict(`This listing is already ${listing.status.replace("_", " ")}`);
  const problems: string[] = [];
  if (listing.photos.length === 0) problems.push("add at least one photo");
  if (!(await PricingPlan.exists({ listing: listing._id, isActive: true }))) problems.push("add at least one active pricing unit");
  const location = await StorageLocation.findById(listing.location).lean();
  if (!location?.isActive) problems.push("choose an active location");
  if (location && location.openingHours.length === 0) problems.push("set opening hours for the location");
  if (problems.length) throw badRequest(`Before submitting, ${problems.join(", ")}.`);

  listing.status = "pending_review";
  listing.submittedAt = new Date();
  listing.reviewNote = undefined;
  await listing.save();
  await audit({ id: user.id, role: "provider" }, "listing.submit", { type: "StorageListing", id: listing.id });
  await notifyAdmins({ type: "listing.pending", title: "New listing to review", body: `"${listing.title}" is waiting for approval.`, link: `/admin/listings?status=pending_review` });
  return listing;
}

export async function archiveListing(user: SessionUser, provider: Provider, listingId: string) {
  await connectDB();
  const listing = await StorageListing.findOneAndUpdate({ _id: listingId, provider: provider._id, status: { $ne: "suspended" } }, { status: "archived" }, { returnDocument: "after" });
  if (!listing) throw notFound("Listing not found or suspended");
  await audit({ id: user.id, role: "provider" }, "listing.archive", { type: "StorageListing", id: listingId });
  // Existing bookings are unaffected: they hold their own price & capacity snapshots.
  return listing;
}

// ================================================================ Pricing plans

/** Recompute denormalized min prices & capacity on the listing (used for search & sorting). */
export async function refreshListingAggregates(listingId: Types.ObjectId | string, session?: ClientSession) {
  const plans = await PricingPlan.find({ listing: listingId, isActive: true }).session(session ?? null).lean();
  const $set: Record<string, number> = { totalUnits: plans.reduce((sum, p) => sum + p.totalUnits, 0) };
  const $unset: Record<string, ""> = {};
  const fields = [
    ["minDailyKobo", "dailyPriceKobo"],
    ["minWeeklyKobo", "weeklyPriceKobo"],
    ["minMonthlyKobo", "monthlyPriceKobo"],
  ] as const;
  for (const [field, key] of fields) {
    const vals = plans.map((p) => p[key]).filter((v): v is number => typeof v === "number");
    if (vals.length) $set[field] = Math.min(...vals);
    else $unset[field] = "";
  }
  await StorageListing.updateOne({ _id: listingId }, Object.keys($unset).length ? { $set, $unset } : { $set }, { session });
}

function planDoc(kind: "item" | "space", input: z.output<typeof pricingPlanSchema>) {
  return {
    name: input.name,
    category: input.category,
    description: input.description || undefined,
    maxDimensionsCm: kind === "item" ? { length: input.maxLengthCm, width: input.maxWidthCm, height: input.maxHeightCm } : undefined,
    maxWeightKg: kind === "item" ? input.maxWeightKg : undefined,
    areaSqm: kind === "space" ? input.areaSqm : undefined,
    volumeCbm: kind === "space" ? input.volumeCbm : undefined,
    spaceType: kind === "space" ? input.spaceType : undefined,
    totalUnits: input.totalUnits,
    dailyPriceKobo: input.dailyPrice ?? null,
    weeklyPriceKobo: input.weeklyPrice ?? null,
    monthlyPriceKobo: input.monthlyPrice ?? null,
    isActive: input.isActive,
  };
}

export async function createPricingPlan(user: SessionUser, provider: Provider, listingId: string, input: z.output<typeof pricingPlanSchema>) {
  return withTransaction(async (session) => {
    const listing = await StorageListing.findOne({ _id: listingId, provider: provider._id }).session(session);
    if (!listing) throw notFound("Listing not found");
    if (["archived", "suspended"].includes(listing.status)) throw conflict(`This listing is ${listing.status}`);
    if ((await PricingPlan.countDocuments({ listing: listing._id }).session(session)) >= 30) throw badRequest("A listing can have at most 30 pricing units");
    if (listing.pricingModel === "space" && !input.areaSqm && !input.volumeCbm) throw badRequest("Space-based units need an area (m²) or volume (m³)");
    const [plan] = await PricingPlan.create([{ listing: listing._id, provider: provider._id, kind: listing.pricingModel, ...planDoc(listing.pricingModel, input) }], { session });
    await refreshListingAggregates(listing._id, session);
    await audit({ id: user.id, role: "provider" }, "pricing_plan.create", { type: "PricingPlan", id: plan!.id }, plan!.name, undefined, session);
    return plan!;
  });
}

/**
 * Price changes apply to new bookings only: every booking stores its own
 * price snapshot. Capacity can be reduced; the reservation check uses the
 * current capacity so new bookings simply stop when it's full.
 */
export async function updatePricingPlan(user: SessionUser, provider: Provider, planId: string, input: z.output<typeof pricingPlanSchema>) {
  return withTransaction(async (session) => {
    const plan = await PricingPlan.findOne({ _id: planId, provider: provider._id }).session(session);
    if (!plan) throw notFound("Pricing unit not found");
    plan.set(planDoc(plan.kind, input));
    // Bump the lock so an in-flight reservation using the old capacity conflicts and retries.
    plan.reservationLock = (plan.reservationLock ?? 0) + 1;
    await plan.save({ session });
    await refreshListingAggregates(plan.listing, session);
    await audit({ id: user.id, role: "provider" }, "pricing_plan.update", { type: "PricingPlan", id: plan.id }, plan.name, undefined, session);
    return plan;
  });
}

// ================================================================ Administration

type ListingDecision = "approve" | "reject" | "suspend" | "reinstate";

export async function reviewListing(admin: SessionUser, listingId: string, decision: ListingDecision, reason: string) {
  if ((decision === "reject" || decision === "suspend") && reason.trim().length < 3) throw badRequest("Please give a reason; it will be shared with the provider");
  const listing = await withTransaction(async (session) => {
    const l = await StorageListing.findById(listingId).session(session);
    if (!l) throw notFound("Listing not found");
    const provider = await ProviderProfile.findById(l.provider).session(session).lean();
    const allowed: Record<ListingDecision, string[]> = {
      approve: ["pending_review"],
      reject: ["pending_review"],
      suspend: ["approved", "pending_review"],
      reinstate: ["suspended"],
    };
    if (!allowed[decision].includes(l.status)) throw conflict(`Cannot ${decision} a listing that is ${l.status.replace("_", " ")}`);
    if ((decision === "approve" || decision === "reinstate") && provider?.status !== "approved") {
      throw conflict("The provider must be verified before this listing can be published");
    }
    l.status = decision === "approve" || decision === "reinstate" ? "approved" : decision === "reject" ? "rejected" : "suspended";
    l.reviewedBy = admin.id as never;
    l.reviewedAt = new Date();
    l.reviewNote = reason || undefined;
    await l.save({ session });
    await audit({ id: admin.id, role: "admin" }, `listing.${decision}`, { type: "StorageListing", id: l.id }, reason || l.title, undefined, session);
    return { listing: l, providerUser: provider?.user.toString() };
  });
  if (listing.providerUser) {
    const text: Record<ListingDecision, [string, string]> = {
      approve: ["Your listing is live", `"${listing.listing.title}" has been approved and is now visible to customers.`],
      reinstate: ["Your listing is live again", `"${listing.listing.title}" has been reinstated.`],
      reject: ["Your listing needs changes", `"${listing.listing.title}" was not approved. Reason: ${reason}`],
      suspend: ["Your listing has been suspended", `"${listing.listing.title}" is hidden from customers. Reason: ${reason}`],
    };
    const [title, body] = text[decision];
    await notify({ userId: listing.providerUser, type: `listing.${decision}`, title, body, link: `/provider/listings/${listingId}` });
  }
  return listing.listing;
}

export async function listListingsForAdmin(filter: { status?: string }, page = 1, pageSize = 25) {
  await connectDB();
  const q = filter.status ? { status: filter.status } : {};
  const [items, total] = await Promise.all([
    StorageListing.find(q)
      .sort({ submittedAt: 1, updatedAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .populate("provider", "displayName status providerType")
      .populate("location", "name area city")
      .lean(),
    StorageListing.countDocuments(q),
  ]);
  return { items, total, page, pageSize };
}

export async function getListingForAdmin(listingId: string) {
  await connectDB();
  const listing = await StorageListing.findById(listingId).populate("provider", "displayName status providerType phone").populate("location").lean();
  if (!listing) throw notFound("Listing not found");
  const plans = await PricingPlan.find({ listing: listing._id }).lean();
  return { listing, plans };
}

// ================================================================ Public

/** Only approved listings from approved providers are ever visible to the public. */
export async function getPublicListing(slug: string) {
  await connectDB();
  const listing = await StorageListing.findOne({ slug, status: "approved" }).lean();
  if (!listing) return null;
  const [provider, location] = await Promise.all([
    ProviderProfile.findById(listing.provider).select("displayName providerType status ratingAverage ratingCount createdAt").lean(),
    StorageLocation.findById(listing.location).select("name area city state landmark nearbyUniversity openingHours securityFeatures isActive").lean(),
  ]);
  if (provider?.status !== "approved" || !location?.isActive) return null;
  const plans = await PricingPlan.find({ listing: listing._id, isActive: true }).select("-reservationLock").sort({ createdAt: 1 }).lean();
  return { listing, provider, location, plans };
}
