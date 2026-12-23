import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { z } from "zod";
import QRCode from "qrcode";
import { connectDB, withTransaction } from "@/lib/db";
import { env } from "@/lib/env";
import { decrypt, encrypt, hmacSha256, numericCode, randomToken, reference, safeEqualHex } from "@/lib/crypto";
import { AppError, badRequest, conflict, notFound } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { smsProvider } from "@/lib/sms";
import { formatDate, humanize } from "@/lib/utils";
import { audit } from "@/modules/admin/audit";
import { getSettings } from "@/modules/admin/settings";
import { notify, notifyAdmins } from "@/modules/notification/service";
import { Booking } from "@/modules/booking/model";
import { addDays, lagosToday, parseDateOnly } from "@/modules/booking/dates";
import { LogisticsRequest } from "@/modules/logistics/model";
import { Payment } from "@/modules/payment/model";
import { InventoryRecord } from "@/modules/inventory/model";
import { COLLECTABLE_STATUSES, type InventoryStatus } from "@/modules/inventory/constants";
import { settleBookingIfEmpty, toSafeRecord } from "@/modules/inventory/service";
import { ProviderProfile } from "@/modules/provider/model";
import { StorageLocation } from "@/modules/storage/model";
import { Subscription } from "@/modules/subscription/model";
import { User } from "@/modules/user/model";
import type { SessionUser } from "@/modules/auth/session";
import { CollectionRequest } from "./model";
import { COLLECTION_CODE_DIGITS, MAX_CODE_ATTEMPTS, MAX_COLLECTION_ADVANCE_DAYS, OPEN_COLLECTION_STATUSES } from "./constants";
import type { approveCollectionSchema, createCollectionSchema, rejectCollectionSchema, releaseCollectionSchema } from "./schemas";

type ProviderCtx = { user: SessionUser; profile: { _id: Types.ObjectId; user?: Types.ObjectId } };
const SECRET_FIELDS = "+codeHash +qrTokenHash +codeEncrypted";

// ---------------------------------------------------------------- Time helpers (Africa/Lagos is UTC+1 all year)

export function lagosDateTime(date: string, time: string): Date {
  return new Date(`${date}T${time}:00+01:00`);
}

type Hours = { day: number; open?: string | null; close?: string | null; closed?: boolean | null }[];
/** Is `at` inside the location's opening hours? Days without an entry count as closed. */
export function isWithinOpeningHours(hours: Hours, at: Date): boolean {
  const lagos = new Date(at.getTime() + 3_600_000);
  const day = hours.find((h) => h.day === lagos.getUTCDay());
  if (!day || day.closed || !day.open || !day.close) return false;
  const hhmm = `${String(lagos.getUTCHours()).padStart(2, "0")}:${String(lagos.getUTCMinutes()).padStart(2, "0")}`;
  return hhmm >= day.open && hhmm < day.close;
}

// ---------------------------------------------------------------- Credentials

const hashCode = (requestId: string, code: string) => hmacSha256(env.authSecret, `collect:${requestId}:code:${code}`);
const hashToken = (requestId: string, token: string) => hmacSha256(env.authSecret, `collect:${requestId}:qr:${token}`);

/** A fresh 6-digit code and QR token. Issuing one replaces (voids) any earlier one. */
async function issueCredential(requestId: string, scheduledFor: Date | undefined | null, now = new Date()) {
  const { collectionCodeTtlMinutes } = await getSettings();
  const code = numericCode(COLLECTION_CODE_DIGITS);
  const token = randomToken(24);
  const from = scheduledFor && scheduledFor > now ? scheduledFor : now;
  return {
    code,
    fields: {
      codeHash: hashCode(requestId, code),
      qrTokenHash: hashToken(requestId, token),
      codeEncrypted: encrypt(JSON.stringify({ code, token })),
      codeIssuedAt: now,
      codeExpiresAt: new Date(from.getTime() + collectionCodeTtlMinutes * 60_000),
      failedAttempts: 0,
    },
  };
}
const VOID_CREDENTIAL = { codeHash: 1, qrTokenHash: 1, codeEncrypted: 1 } as const;

export function scanUrl(requestId: string, token: string) {
  return `${env.appUrl}/provider/collections/${requestId}/scan?t=${encodeURIComponent(token)}`;
}

/** Unpaid monthly storage blocks collection until it's settled. */
async function assertNotPastDue(bookingId: Types.ObjectId, who: "customer" | "provider") {
  if (await Subscription.exists({ booking: bookingId, status: "past_due" })) {
    throw new AppError(
      "CONFLICT",
      who === "customer"
        ? "Your monthly storage payment is overdue. Pay it from Monthly payments, then request collection."
        : "The customer's monthly payment is overdue, so these items can't be released yet. STORESPACE has asked them to pay.",
      { reason: "past_due" },
    );
  }
}

/** Put items back to how they were before the request (in storage, or damaged). */
async function restoreItems(requestId: Types.ObjectId, by: string, note: string, session: ClientSession) {
  const recs = await InventoryRecord.find({ collectionRequest: requestId, status: "collection_requested" }).session(session);
  const at = new Date();
  for (const r of recs) {
    const back = (r.statusBeforeCollection ?? "in_storage") as InventoryStatus;
    r.status = back;
    r.collectionRequest = undefined;
    r.statusBeforeCollection = undefined;
    r.history.push({ status: back, at, by, note });
    await r.save({ session });
  }
}

async function providerUserId(providerId: Types.ObjectId) {
  const p = await ProviderProfile.findById(providerId).select("user").lean();
  return p?.user.toString();
}

/** A return-delivery job that hasn't left the facility is cancelled with its collection. */
async function cancelLinkedLogistics(requestId: Types.ObjectId, by: string, note: string, session: ClientSession) {
  const now = new Date();
  await LogisticsRequest.updateMany(
    { collectionRequest: requestId, status: { $in: ["requested", "assigned"] } },
    { $set: { status: "cancelled", cancelledAt: now, cancellationReason: note }, $push: { history: { status: "cancelled", at: now, by, note } } },
    { session },
  );
}

/**
 * Return delivery: the hand-over code is for the logistics partner's driver,
 * issued when an admin assigns the job. Replaces any earlier code.
 */
export async function issueHandoverCredential(requestId: Types.ObjectId, scheduledFor: Date, session: ClientSession) {
  const cred = await issueCredential(requestId.toString(), scheduledFor);
  const res = await CollectionRequest.updateOne({ _id: requestId, status: "approved", method: "return_delivery" }, { $set: { ...cred.fields, scheduledFor } }, { session });
  if (res.modifiedCount !== 1) throw conflict("The collection for this delivery is no longer open");
  return { code: cred.code, expiresAt: cred.fields.codeExpiresAt };
}

/** Logistics cancelled a delivery that hasn't left: the collection is cancelled and items go back to storage. */
export async function cancelCollectionForLogistics(requestId: Types.ObjectId, by: string, reason: string, session: ClientSession) {
  const res = await CollectionRequest.updateOne(
    { _id: requestId, status: { $in: OPEN_COLLECTION_STATUSES } },
    { $set: { status: "cancelled", cancelledAt: new Date(), cancelledBy: by, rejectionReason: reason }, $unset: VOID_CREDENTIAL },
    { session },
  );
  if (res.modifiedCount === 1) await restoreItems(requestId, by, `Delivery cancelled: ${reason}`, session);
}

/** Admin only: the current hand-over code for a return delivery (to pass to the driver). */
export async function handoverCodeFor(requestId: Types.ObjectId | string) {
  const req = await CollectionRequest.findById(requestId).select("+codeEncrypted status codeExpiresAt method").lean();
  if (!req || req.method !== "return_delivery" || req.status !== "approved" || !req.codeEncrypted || !req.codeExpiresAt || req.codeExpiresAt <= new Date()) return null;
  return { code: (JSON.parse(decrypt(req.codeEncrypted)) as { code: string }).code, expiresAt: req.codeExpiresAt };
}

// ---------------------------------------------------------------- Customer

export async function createCollectionRequest(user: SessionUser, bookingId: string, input: z.output<typeof createCollectionSchema>) {
  await connectDB();
  await rateLimit(`collection-create:${user.id}`, 10, 3600);
  const booking = await Booking.findOne({ _id: bookingId, customer: user.id, confirmedAt: { $ne: null } }).lean();
  if (!booking) throw notFound("Booking not found");
  await assertNotPastDue(booking._id, "customer");

  const now = new Date();
  const delivery = input.method === "return_delivery";
  let preferredAt: Date | undefined;
  if (delivery) {
    if (!booking.returnDelivery) throw conflict("Your booking doesn't include return delivery. Collect in person instead.");
    preferredAt = lagosDateTime(input.date!, input.time ?? "10:00");
    if (parseDateOnly(input.date!)! <= lagosToday()) throw badRequest("Choose a delivery day from tomorrow", [{ path: "date", message: "Too soon" }]);
    if (preferredAt > addDays(now, MAX_COLLECTION_ADVANCE_DAYS)) throw badRequest(`Choose a day in the next ${MAX_COLLECTION_ADVANCE_DAYS} days`, [{ path: "date", message: "Too far ahead" }]);
  } else if (input.date && input.time) {
    preferredAt = lagosDateTime(input.date, input.time);
    if (preferredAt.getTime() < now.getTime() + 60 * 60_000) throw badRequest("Choose a time at least an hour from now", [{ path: "time", message: "Too soon" }]);
    if (preferredAt > addDays(now, MAX_COLLECTION_ADVANCE_DAYS)) throw badRequest(`Choose a time in the next ${MAX_COLLECTION_ADVANCE_DAYS} days`, [{ path: "date", message: "Too far ahead" }]);
    const loc = await StorageLocation.findById(booking.location).select("name openingHours").lean();
    if (loc && !isWithinOpeningHours(loc.openingHours, preferredAt)) {
      throw badRequest(`${loc.name} is closed at that time. Choose a time during its opening hours.`, [{ path: "time", message: "Outside opening hours" }]);
    }
  }

  const req = await withTransaction(async (session) => {
    await Booking.updateOne({ _id: booking._id }, { $inc: { inventoryLock: 1 } }, { session });
    if (delivery && (await CollectionRequest.exists({ booking: booking._id, method: "return_delivery", status: { $in: ["requested", "approved", "completed"] } }).session(session))) {
      throw conflict("Your booking includes one return delivery, and it has already been requested. Collect the rest in person, or contact STORESPACE.");
    }
    const recs = await InventoryRecord.find({ _id: { $in: input.items }, booking: booking._id, customer: user.id }).session(session);
    if (recs.length !== input.items.length) throw notFound("Some of those items aren't part of this booking");
    const blocked = recs.find((r) => !COLLECTABLE_STATUSES.includes(r.status));
    if (blocked) throw conflict(`${blocked.name} can't be collected right now (${humanize(blocked.status).toLowerCase()})`);

    const [created] = await CollectionRequest.create(
      [
        {
          reference: reference("COL", 8),
          booking: booking._id,
          customer: booking.customer,
          provider: booking.provider,
          items: recs.map((r) => r._id),
          method: input.method,
          collectorName: input.collectorName,
          deliveryAddress: delivery ? input.deliveryAddress : undefined,
          preferredAt,
          status: "requested",
          customerNote: input.customerNote,
        },
      ],
      { session },
    );
    for (const r of recs) {
      const res = await InventoryRecord.updateOne(
        { _id: r._id, status: r.status },
        { $set: { status: "collection_requested", statusBeforeCollection: r.status, collectionRequest: created!._id }, $push: { history: { status: "collection_requested", at: now, by: user.id, note: created!.reference } } },
        { session },
      );
      if (res.modifiedCount !== 1) throw conflict("One of those items just changed. Refresh and try again.");
    }
    await audit({ id: user.id, role: "customer" }, "collection.request", { type: "CollectionRequest", id: created!._id }, `${created!.reference} for ${booking.reference}`, { items: recs.length }, session);
    return created!;
  });

  const providerUser = await providerUserId(booking.provider);
  if (providerUser) {
    await notify({
      userId: providerUser,
      type: "collection.requested",
      title: `Collection requested (${booking.reference})`,
      body: delivery
        ? `The customer wants ${req.items.length} item(s) delivered back around ${formatDate(preferredAt, true)}. Approve it and STORESPACE will send a logistics partner to collect them.`
        : `${input.collectorName} wants to collect ${req.items.length} item(s) ${preferredAt ? `on ${formatDate(preferredAt, true)}` : "during your opening hours"}. Approve or reject the request.`,
      link: `/provider/collections/${req._id}`,
    });
  }
  return req;
}

/** Customer: replace an expired or lost code. The old code stops working at once. */
export async function reissueCollectionCode(user: SessionUser, requestId: string) {
  await connectDB();
  await rateLimit(`collection-reissue:${user.id}`, 5, 3600);
  const req = await CollectionRequest.findOne({ _id: requestId, customer: user.id }).lean();
  if (!req) throw notFound("Collection not found");
  if (req.status !== "approved") throw conflict("A code is only issued once the provider approves the collection");
  if (req.method !== "in_person") throw conflict("For deliveries, STORESPACE gives the hand-over code to the logistics partner");
  await assertNotPastDue(req.booking, "customer");
  const cred = await issueCredential(req._id.toString(), req.scheduledFor);
  const res = await CollectionRequest.updateOne({ _id: req._id, status: "approved" }, { $set: cred.fields });
  if (res.modifiedCount !== 1) throw conflict("This collection just changed. Refresh the page.");
  await audit({ id: user.id, role: "customer" }, "collection.code_reissued", { type: "CollectionRequest", id: req._id }, req.reference);
  await sendCodeBySms(user.id, req.reference, cred.code, cred.fields.codeExpiresAt);
}

export async function cancelCollectionRequest(user: SessionUser, requestId: string) {
  await connectDB();
  const req = await CollectionRequest.findOne({ _id: requestId, customer: user.id }).lean();
  if (!req) throw notFound("Collection not found");
  if (!OPEN_COLLECTION_STATUSES.includes(req.status)) throw conflict(`This collection is already ${req.status}`);
  await withTransaction(async (session) => {
    const res = await CollectionRequest.updateOne(
      { _id: req._id, status: { $in: OPEN_COLLECTION_STATUSES } },
      { $set: { status: "cancelled", cancelledAt: new Date(), cancelledBy: user.id }, $unset: VOID_CREDENTIAL },
      { session },
    );
    if (res.modifiedCount !== 1) throw conflict("This collection just changed. Refresh the page.");
    await restoreItems(req._id, user.id, `${req.reference} cancelled by customer`, session);
    await cancelLinkedLogistics(req._id, user.id, "Cancelled by the customer", session);
    await audit({ id: user.id, role: "customer" }, "collection.cancel", { type: "CollectionRequest", id: req._id }, req.reference, undefined, session);
  });
  const providerUser = await providerUserId(req.provider);
  if (providerUser) await notify({ userId: providerUser, type: "collection.cancelled", title: `Collection cancelled (${req.reference})`, body: "The customer cancelled this collection. The items stay in storage.", link: `/provider/collections/${req._id}`, email: false });
}

async function sendCodeBySms(userId: string, ref: string, code: string, expiresAt: Date) {
  const u = await User.findById(userId).select("phone").lean();
  if (!u?.phone) return;
  // No-op until an SMS provider is configured. The code is never put in email or in-app notifications.
  await smsProvider()
    .send(u.phone, `STORESPACE: your collection code for ${ref} is ${code}. Valid until ${formatDate(expiresAt, true)}. Only give it to the provider when you are handed your items.`)
    .catch(() => undefined);
}

// ---------------------------------------------------------------- Provider

async function loadForProvider(ctx: ProviderCtx, requestId: string, withSecrets = false) {
  const q = CollectionRequest.findOne({ _id: requestId, provider: ctx.profile._id });
  const req = await (withSecrets ? q.select(SECRET_FIELDS) : q).lean();
  if (!req) throw notFound("Collection not found");
  return req;
}

export async function approveCollection(ctx: ProviderCtx, requestId: string, input: z.output<typeof approveCollectionSchema>) {
  await connectDB();
  const req = await loadForProvider(ctx, requestId);
  if (req.status !== "requested") throw conflict(`This collection is already ${req.status}`);
  await assertNotPastDue(req.booking, "provider");
  const now = new Date();
  if (req.method === "return_delivery") return approveDelivery(ctx, req, now);
  const scheduledFor = input.date && input.time ? lagosDateTime(input.date, input.time) : (req.preferredAt ?? undefined);
  if (input.date && scheduledFor && scheduledFor < now) throw badRequest("Choose a time in the future", [{ path: "time", message: "In the past" }]);
  const cred = await issueCredential(req._id.toString(), scheduledFor, now);
  const res = await CollectionRequest.updateOne(
    { _id: req._id, status: "requested" },
    { $set: { status: "approved", approvedBy: ctx.user.id, approvedAt: now, ...(scheduledFor ? { scheduledFor } : {}), ...cred.fields } },
  );
  if (res.modifiedCount !== 1) throw conflict("This collection just changed. Refresh the page.");
  await audit({ id: ctx.user.id, role: "provider" }, "collection.approve", { type: "CollectionRequest", id: req._id }, req.reference, { scheduledFor });
  await notify({
    userId: req.customer.toString(),
    type: "collection.approved",
    title: `Collection approved (${req.reference})`,
    body: `${scheduledFor ? `Collect on ${formatDate(scheduledFor, true)}.` : "Collect any time during opening hours."} Your one-time collection code and QR code are on your booking page. Only show them when you're handed your items.`,
    link: `/customer/bookings/${req.booking}`,
  });
  await sendCodeBySms(req.customer.toString(), req.reference, cred.code, cred.fields.codeExpiresAt);
}

/** Provider agrees to hand items to a logistics partner; STORESPACE then assigns one. */
async function approveDelivery(ctx: ProviderCtx, req: { _id: Types.ObjectId; booking: Types.ObjectId; customer: Types.ObjectId; provider: Types.ObjectId; reference: string; preferredAt?: Date | null; deliveryAddress?: unknown }, now: Date) {
  const booking = await Booking.findById(req.booking).select("location pricing.returnDeliveryFeeKobo reference").lean();
  if (!booking || !req.deliveryAddress || !req.preferredAt) throw conflict("This delivery request is incomplete");
  const payment = await Payment.findOne({ booking: req.booking, purpose: "booking", status: { $in: ["success", "partially_refunded"] } }).select("_id").lean();
  const lg = await withTransaction(async (session) => {
    const res = await CollectionRequest.updateOne({ _id: req._id, status: "requested" }, { $set: { status: "approved", approvedBy: ctx.user.id, approvedAt: now } }, { session });
    if (res.modifiedCount !== 1) throw conflict("This collection just changed. Refresh the page.");
    const [created] = await LogisticsRequest.create(
      [
        {
          reference: reference("LG"),
          type: "return_delivery",
          booking: req.booking,
          customer: req.customer,
          provider: req.provider,
          location: booking.location,
          collectionRequest: req._id,
          address: req.deliveryAddress,
          preferredDate: req.preferredAt,
          feeKobo: booking.pricing.returnDeliveryFeeKobo ?? 0,
          payment: payment?._id,
          status: "requested",
          history: [{ status: "requested", at: now, by: ctx.user.id, note: `Provider approved ${req.reference}` }],
        },
      ],
      { session },
    );
    await CollectionRequest.updateOne({ _id: req._id }, { $set: { logisticsRequest: created!._id } }, { session });
    await audit({ id: ctx.user.id, role: "provider" }, "collection.approve", { type: "CollectionRequest", id: req._id }, `${req.reference} (return delivery)`, { logistics: created!.reference }, session);
    return created!;
  });
  await notify({
    userId: req.customer.toString(),
    type: "collection.approved",
    title: `Return delivery approved (${req.reference})`,
    body: `The provider approved your return delivery. STORESPACE will assign a delivery partner and confirm the day with you.`,
    link: `/customer/bookings/${req.booking}`,
  });
  await notifyAdmins({ type: "logistics.requested", title: `Return delivery to assign (${lg.reference})`, body: `Booking ${booking.reference}: deliver ${formatDate(req.preferredAt, true)}. Assign a logistics partner.`, link: `/admin/logistics/${lg._id}` });
}

export async function rejectCollection(ctx: ProviderCtx, requestId: string, input: z.output<typeof rejectCollectionSchema>) {
  await connectDB();
  const req = await loadForProvider(ctx, requestId);
  if (!OPEN_COLLECTION_STATUSES.includes(req.status)) throw conflict(`This collection is already ${req.status}`);
  await withTransaction(async (session) => {
    const res = await CollectionRequest.updateOne(
      { _id: req._id, status: { $in: OPEN_COLLECTION_STATUSES } },
      { $set: { status: "rejected", rejectionReason: input.reason }, $unset: VOID_CREDENTIAL },
      { session },
    );
    if (res.modifiedCount !== 1) throw conflict("This collection just changed. Refresh the page.");
    await restoreItems(req._id, ctx.user.id, `${req.reference} rejected: ${input.reason}`, session);
    await cancelLinkedLogistics(req._id, ctx.user.id, `Rejected by the provider: ${input.reason}`, session);
    await audit({ id: ctx.user.id, role: "provider" }, "collection.reject", { type: "CollectionRequest", id: req._id }, req.reference, { reason: input.reason }, session);
  });
  await notify({
    userId: req.customer.toString(),
    type: "collection.rejected",
    title: `Collection not approved (${req.reference})`,
    body: `The provider couldn't approve this collection: "${input.reason}". Your items are still in storage; you can request another time.`,
    link: `/customer/bookings/${req.booking}`,
  });
}

/**
 * Hand belongings back. The provider must enter the customer's code (or scan
 * their QR code). The credential is checked against its HMAC in constant
 * time, must be unexpired, and is consumed in the same transaction that
 * marks the items released, so it can never be used twice.
 */
export async function releaseCollection(ctx: ProviderCtx, requestId: string, input: z.output<typeof releaseCollectionSchema>) {
  await connectDB();
  await rateLimit(`collection-verify:${ctx.profile._id}`, 30, 900);
  const req = await loadForProvider(ctx, requestId, true);
  if (req.status === "completed") throw conflict(`These items were already released on ${formatDate(req.completedAt, true)}`);
  if (req.status !== "approved") throw conflict(req.status === "requested" ? "Approve the collection first" : `This collection was ${req.status}`);
  if (!req.codeHash || !req.qrTokenHash || !req.codeIssuedAt) throw conflict("There's no valid code for this collection. Ask the customer to get a new code from their booking page.");
  const now = new Date();
  if (!req.codeExpiresAt || req.codeExpiresAt <= now) throw conflict(`This code expired on ${formatDate(req.codeExpiresAt, true)}. Ask the customer to get a new code from their booking page.`);
  if ((req.failedAttempts ?? 0) >= MAX_CODE_ATTEMPTS) throw conflict("Too many wrong codes were entered. Ask the customer to get a new code.");

  const id = req._id.toString();
  const via = input.code ? "code" : "qr";
  const ok = input.code ? safeEqualHex(hashCode(id, input.code), req.codeHash) : safeEqualHex(hashToken(id, input.token!), req.qrTokenHash);
  if (!ok) {
    const after = await CollectionRequest.findOneAndUpdate({ _id: req._id, codeIssuedAt: req.codeIssuedAt, status: "approved" }, { $inc: { failedAttempts: 1 } }, { returnDocument: "after" }).lean();
    const left = MAX_CODE_ATTEMPTS - (after?.failedAttempts ?? MAX_CODE_ATTEMPTS);
    await audit({ id: ctx.user.id, role: "provider" }, "collection.code_failed", { type: "CollectionRequest", id: req._id }, req.reference, { via, attempts: after?.failedAttempts });
    if (left <= 0) {
      await CollectionRequest.updateOne({ _id: req._id, codeIssuedAt: req.codeIssuedAt }, { $unset: VOID_CREDENTIAL });
      await notify({
        userId: req.customer.toString(),
        type: "collection.code_locked",
        title: `Collection code blocked (${req.reference})`,
        body: "Several wrong codes were entered for your collection, so we blocked the code to protect your belongings. Get a new code from your booking page when you're at the facility. If this wasn't you, contact STORESPACE.",
        link: `/customer/bookings/${req.booking}`,
      });
      throw badRequest("Wrong code. The code is now blocked; the customer needs to get a new one.");
    }
    throw badRequest(via === "qr" ? "This QR code isn't valid for this collection." : `That code is wrong. ${left} attempt${left === 1 ? "" : "s"} left.`, [{ path: "code", message: "Wrong code" }]);
  }
  await assertNotPastDue(req.booking, "provider");
  const delivery = req.method === "return_delivery";
  const job = delivery ? await LogisticsRequest.findOne({ collectionRequest: req._id, status: "assigned" }).populate("partner", "name").lean() : null;
  if (delivery && !job) throw conflict("No logistics partner is assigned to this delivery yet");
  const partnerName = (job?.partner as { name?: string } | null | undefined)?.name;

  const result = await withTransaction(async (session) => {
    const claimed = await CollectionRequest.findOneAndUpdate(
      { _id: req._id, status: "approved", codeIssuedAt: req.codeIssuedAt, codeUsedAt: null, codeExpiresAt: { $gt: now } },
      { $set: { status: "completed", codeUsedAt: now, completedAt: now, releasedBy: ctx.user.id, releasedTo: input.releasedTo }, $unset: VOID_CREDENTIAL },
      { session, returnDocument: "after" },
    );
    if (!claimed) throw conflict("This code has already been used or replaced. Refresh the page.");
    const res = await InventoryRecord.updateMany(
      { _id: { $in: req.items }, collectionRequest: req._id, status: "collection_requested" },
      {
        $set: { status: "released", releasedAt: now, releasedBy: ctx.user.id, releasedTo: input.releasedTo },
        $unset: { statusBeforeCollection: 1 },
        $push: { history: { status: "released", at: now, by: ctx.user.id, note: `Released to ${input.releasedTo}; ${via === "qr" ? "QR code" : "collection code"} verified (${req.reference})` } },
      },
      { session },
    );
    if (res.modifiedCount !== req.items.length) throw conflict("Some items in this collection changed, so nothing was released. Refresh and try again.");
    if (job) {
      const moved = await LogisticsRequest.updateOne(
        { _id: job._id, status: "assigned" },
        { $set: { status: "in_transit", inTransitAt: now }, $push: { history: { status: "in_transit", at: now, by: ctx.user.id, note: `Handed to ${input.releasedTo}` } } },
        { session },
      );
      if (moved.modifiedCount !== 1) throw conflict("The delivery job changed. Refresh and try again.");
    }
    const settled = await settleBookingIfEmpty(req.booking, ctx.user.id, session, now);
    await audit({ id: ctx.user.id, role: "provider" }, "collection.release", { type: "CollectionRequest", id: req._id }, `${req.reference}: ${req.items.length} item(s) released to ${input.releasedTo}`, { via, releasedTo: input.releasedTo, bookingCompleted: settled.completed }, session);
    return settled;
  });

  await notify({
    userId: req.customer.toString(),
    type: "collection.released",
    title: delivery ? `On the way to you (${req.reference})` : `Belongings released (${req.reference})`,
    body: delivery
      ? `${req.items.length} item(s) were handed to ${input.releasedTo}${partnerName ? ` of ${partnerName}` : ""} on ${formatDate(now, true)} for delivery to you. Confirm on your booking page when they arrive.`
      : `${req.items.length} item(s) were handed to ${input.releasedTo} on ${formatDate(now, true)}, verified with your collection ${via === "qr" ? "QR code" : "code"}. If this wasn't you or someone you sent, contact STORESPACE straight away.${
      result.completed ? ` Nothing of yours is left in storage, so your booking is complete${result.subscriptionStopped ? " and there will be no more monthly charges" : ""}.` : ""
    }`,
    link: `/customer/bookings/${req.booking}`,
  });
  return { reference: req.reference, itemsReleased: req.items.length, bookingCompleted: result.completed };
}

// ---------------------------------------------------------------- Queries

const PUBLIC_FIELDS = "reference booking items logisticsRequest method collectorName preferredAt scheduledFor status codeIssuedAt codeExpiresAt codeUsedAt failedAttempts approvedAt rejectionReason completedAt releasedTo customerNote cancelledAt createdAt";

/**
 * The customer's collections for a booking. An approved, unexpired request
 * carries its code and a QR code (SVG) for the customer to show.
 */
export async function listCustomerCollections(userId: string, bookingId: Types.ObjectId | string) {
  await connectDB();
  const reqs = await CollectionRequest.find({ booking: bookingId, customer: userId }).select(`${PUBLIC_FIELDS} +codeEncrypted`).sort({ createdAt: -1 }).lean();
  const now = new Date();
  return Promise.all(
    reqs.map(async ({ codeEncrypted, ...r }) => {
      let credential: { code: string; qrSvg: string; expiresAt: Date } | undefined;
      // Delivery hand-over codes belong to the driver, not the customer.
      if (r.method === "in_person" && r.status === "approved" && codeEncrypted && r.codeExpiresAt && r.codeExpiresAt > now) {
        const { code, token } = JSON.parse(decrypt(codeEncrypted)) as { code: string; token: string };
        const qrSvg = await QRCode.toString(scanUrl(r._id.toString(), token), { type: "svg", errorCorrectionLevel: "M", margin: 1, width: 220 });
        credential = { code, qrSvg, expiresAt: r.codeExpiresAt };
      }
      return { ...r, credential, codeExpired: r.method === "in_person" && r.status === "approved" && !credential };
    }),
  );
}

export async function listProviderCollections(providerId: string, filter: { status?: string }, page = 1, pageSize = 25) {
  await connectDB();
  const q = { provider: providerId, ...(filter.status ? { status: filter.status } : {}) };
  const [items, total, openCount] = await Promise.all([
    CollectionRequest.find(q).select(PUBLIC_FIELDS).populate("customer", "name").populate("booking", "reference").sort({ status: 1, createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    CollectionRequest.countDocuments(q),
    CollectionRequest.countDocuments({ provider: providerId, status: "requested" }),
  ]);
  return { items, total, pageSize, openCount };
}

/** Provider view of one request: the items, who's coming, never the code. */
export async function getProviderCollection(providerId: string, requestId: string) {
  await connectDB();
  const req = await CollectionRequest.findOne({ _id: requestId, provider: providerId }).select(PUBLIC_FIELDS).populate("customer", "name phone").populate("booking", "reference status").lean();
  if (!req) return null;
  const [items, pastDue, delivery] = await Promise.all([
    InventoryRecord.find({ _id: { $in: req.items } }).select("inventoryRef name category quantity condition storageSlot status photos").lean(),
    Subscription.exists({ booking: (req.booking as unknown as { _id: Types.ObjectId })._id, status: "past_due" }),
    // The delivery job without its address: the provider only needs who's coming and when.
    req.method === "return_delivery" ? LogisticsRequest.findOne({ collectionRequest: req._id }).select("reference status scheduledFor partner").populate("partner", "name phone").sort({ createdAt: -1 }).lean() : null,
  ]);
  return { request: req, items: items.map(toSafeRecord), pastDue: !!pastDue, delivery };
}
