import "server-only";
import type { ClientSession, Types } from "mongoose";
import { connectDB, withTransaction } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { audit } from "@/modules/admin/audit";
import type { SessionUser } from "@/modules/auth/session";
import { Booking } from "@/modules/booking/model";
import { notify } from "@/modules/notification/service";
import { ProviderProfile } from "@/modules/provider/model";
import { StorageListing } from "@/modules/storage/model";
import { User } from "@/modules/user/model";
import { Review } from "./model";

/** Published reviews for a listing, with only the reviewer's first name shown. */
export async function listPublicReviews(listingId: string, limit = 20) {
  await connectDB();
  const reviews = await Review.find({ listing: listingId, status: "published" }).sort({ createdAt: -1 }).limit(limit).select("customer rating comment createdAt").lean();
  const users = await User.find({ _id: { $in: reviews.map((r) => r.customer) } }).select("name").lean();
  const names = new Map(users.map((u) => [u._id.toString(), u.name.split(" ")[0] ?? "Customer"]));
  return reviews.map((r) => ({ id: r._id.toString(), name: names.get(r.customer.toString()) ?? "Customer", rating: r.rating, comment: r.comment, createdAt: r.createdAt }));
}

// ---------------------------------------------------------------- Writing and moderating reviews

/** Recompute a listing's and its provider's rating from published reviews. */
async function refreshRatings(listingId: Types.ObjectId, providerId: Types.ObjectId, session: ClientSession) {
  const agg = async (match: Record<string, unknown>) => {
    const [r] = await Review.aggregate<{ avg: number; n: number }>([{ $match: { ...match, status: "published" } }, { $group: { _id: null, avg: { $avg: "$rating" }, n: { $sum: 1 } } }]).session(session);
    // Ratings are 1–5 stars, not money: one decimal place is plenty.
    return { ratingAverage: r ? Math.round(r.avg * 10) / 10 : 0, ratingCount: r?.n ?? 0 };
  };
  await StorageListing.updateOne({ _id: listingId }, { $set: await agg({ listing: listingId }) }, { session });
  await ProviderProfile.updateOne({ _id: providerId }, { $set: await agg({ provider: providerId }) }, { session });
}

/** Customers review a booking once it has started (active or completed). One review per booking. */
export async function submitReview(user: SessionUser, bookingId: string, input: { rating: number; comment?: string }) {
  await rateLimit(`review:${user.id}`, 10, 3600);
  const created = await withTransaction(async (session) => {
    const b = await Booking.findOne({ _id: bookingId, customer: user.id }).select("reference status listing provider").session(session).lean();
    if (!b) throw notFound("Booking not found");
    if (b.status !== "active" && b.status !== "completed") throw badRequest("You can review a booking once your belongings are in storage");
    if (await Review.exists({ booking: b._id }).session(session)) throw conflict("You've already reviewed this booking");
    const [r] = await Review.create([{ booking: b._id, customer: user.id, listing: b.listing, provider: b.provider, rating: input.rating, comment: input.comment, status: "published" }], { session });
    await refreshRatings(b.listing, b.provider, session);
    await audit({ id: user.id, role: "customer" }, "review.create", { type: "Review", id: r!._id }, `${input.rating}★ on ${b.reference}`, undefined, session);
    return { review: r!, provider: b.provider, reference: b.reference };
  });
  const p = await ProviderProfile.findById(created.provider).select("user").lean();
  if (p) await notify({ userId: p.user.toString(), type: "review.new", title: "New review", body: `A customer left a ${created.review.rating}-star review for booking ${created.reference}.`, link: "/provider/listings", email: false });
  return { id: created.review._id.toString() };
}

/** Admin moderation: hide a review (e.g. abusive or off-topic) or publish it again. Ratings follow. */
export async function setReviewStatus(admin: SessionUser, reviewId: string, status: "published" | "hidden", reason?: string) {
  return withTransaction(async (session) => {
    const r = await Review.findOneAndUpdate({ _id: reviewId, status: status === "hidden" ? "published" : "hidden" }, { $set: { status } }, { session, returnDocument: "after" });
    if (!r) throw (await Review.exists({ _id: reviewId }).session(session)) ? conflict(`This review is already ${status}`) : notFound("Review not found");
    await refreshRatings(r.listing, r.provider, session);
    await audit({ id: admin.id, role: "admin" }, status === "hidden" ? "review.hide" : "review.publish", { type: "Review", id: r._id }, reason, undefined, session);
    return r;
  });
}

export async function listReviewsForAdmin(filter: { status?: "published" | "hidden"; maxRating?: number }, page = 1, pageSize = 25) {
  await connectDB();
  const q: Record<string, unknown> = {};
  if (filter.status) q.status = filter.status;
  if (filter.maxRating) q.rating = { $lte: filter.maxRating };
  const [items, total] = await Promise.all([
    Review.find(q).populate("customer", "name").populate("listing", "title slug").populate("booking", "reference").sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Review.countDocuments(q),
  ]);
  return { items, total, pageSize };
}

export async function reviewForBooking(bookingId: string) {
  await connectDB();
  return Review.findOne({ booking: bookingId }).select("rating comment status createdAt").lean();
}
