import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { z } from "zod";
import { connectDB, withTransaction } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { smsProvider } from "@/lib/sms";
import { escapeRegex, formatDate } from "@/lib/utils";
import { audit } from "@/modules/admin/audit";
import { notify } from "@/modules/notification/service";
import { Booking } from "@/modules/booking/model";
import { lagosToday, parseDateOnly } from "@/modules/booking/dates";
import { CollectionRequest } from "@/modules/collection/model";
import { cancelCollectionForLogistics, handoverCodeFor, issueHandoverCredential, lagosDateTime } from "@/modules/collection/service";
import { InventoryRecord } from "@/modules/inventory/model";
import { settleBookingIfEmpty } from "@/modules/inventory/service";
import { ProviderProfile } from "@/modules/provider/model";
import type { SessionUser } from "@/modules/auth/session";
import { LogisticsPartner, LogisticsRequest } from "./model";
import type { LogisticsStatus, LogisticsType } from "./constants";
import type { assignLogisticsSchema, cancelLogisticsSchema, partnerSchema, reschedulePickupSchema } from "./schemas";

type ProviderCtx = { user: SessionUser; profile: { _id: Types.ObjectId } };
type Job = NonNullable<Awaited<ReturnType<typeof loadJob>>>;
const actor = (u: SessionUser) => ({ id: u.id, role: u.role as "admin" | "provider" | "customer" });

async function loadJob(id: string, filter: Record<string, unknown> = {}) {
  return LogisticsRequest.findOne({ _id: id, ...filter }).lean();
}

/**
 * Move a job from one of `from` to `to` atomically. The status filter makes
 * double clicks and two admins acting at once harmless: only one wins.
 */
async function transition(job: Job, from: LogisticsStatus[], to: LogisticsStatus, by: string, note: string | undefined, set: Record<string, unknown> = {}, session?: ClientSession) {
  if (!from.includes(job.status)) throw conflict(`This ${job.type === "pickup" ? "pickup" : "delivery"} is ${job.status.replace(/_/g, " ")}`);
  const now = new Date();
  const res = await LogisticsRequest.updateOne(
    { _id: job._id, status: { $in: from } },
    { $set: { status: to, ...set }, $push: { history: { status: to, at: now, by, note } } },
    session ? { session } : undefined,
  );
  if (res.modifiedCount !== 1) throw conflict("This job just changed. Refresh the page.");
  return now;
}

async function providerUser(providerId: Types.ObjectId) {
  return (await ProviderProfile.findById(providerId).select("user").lean())?.user.toString();
}

const kind = (t: LogisticsType) => (t === "pickup" ? "pickup" : "return delivery");

// ---------------------------------------------------------------- Partners (admin)

export async function listPartners(opts: { activeOnly?: boolean } = {}) {
  await connectDB();
  return LogisticsPartner.find(opts.activeOnly ? { isActive: true } : {}).sort({ isActive: -1, name: 1 }).lean();
}

export async function createPartner(admin: SessionUser, input: z.output<typeof partnerSchema>) {
  await connectDB();
  const p = await LogisticsPartner.create(input);
  await audit(actor(admin), "logistics.partner_create", { type: "LogisticsPartner", id: p._id }, p.name);
  return p;
}

export async function updatePartner(admin: SessionUser, id: string, input: z.output<typeof partnerSchema>) {
  await connectDB();
  const p = await LogisticsPartner.findByIdAndUpdate(id, { $set: input }, { returnDocument: "after", runValidators: true });
  if (!p) throw notFound("Partner not found");
  await audit(actor(admin), "logistics.partner_update", { type: "LogisticsPartner", id: p._id }, p.name, { isActive: p.isActive });
  return p;
}

// ---------------------------------------------------------------- Operations (admin)

/** Does the partner say they cover this address? Empty coverage means "anywhere". */
export function coversAddress(coverage: string[], address: { area?: string; city?: string }) {
  if (coverage.length === 0) return true;
  const norm = (s?: string) => (s ?? "").trim().toLowerCase();
  return coverage.some((c) => [norm(address.area), norm(address.city)].includes(norm(c)));
}

export async function assignLogistics(admin: SessionUser, id: string, input: z.output<typeof assignLogisticsSchema>) {
  await connectDB();
  const job = await loadJob(id);
  if (!job) throw notFound("Logistics request not found");
  const partner = await LogisticsPartner.findOne({ _id: input.partnerId, isActive: true }).lean();
  if (!partner) throw badRequest("Choose an active logistics partner", [{ path: "partnerId", message: "Not available" }]);
  const day = parseDateOnly(input.date)!;
  const scheduledFor = lagosDateTime(input.date, input.time);
  if (scheduledFor < new Date()) throw badRequest("Choose a time in the future", [{ path: "time", message: "In the past" }]);
  const booking = await Booking.findById(job.booking).select("reference startDate endDate status").lean();
  if (!booking) throw notFound("Booking not found");
  if (job.type === "pickup" && (day < booking.startDate || day > booking.endDate)) {
    throw badRequest(`Pickups must fall within the booking (${formatDate(booking.startDate)} – ${formatDate(booking.endDate)})`, [{ path: "date", message: "Outside the booking" }]);
  }
  const reassign = job.status === "assigned";

  const handover = await withTransaction(async (session) => {
    await transition(job, ["requested", "assigned"], "assigned", admin.id, `${reassign ? "Reassigned" : "Assigned"} to ${partner.name} for ${formatDate(scheduledFor, true)}${input.note ? `: ${input.note}` : ""}`, { partner: partner._id, assignedBy: admin.id, assignedAt: new Date(), scheduledFor, ...(input.note ? { notes: input.note } : {}) }, session);
    const code = job.type === "return_delivery" && job.collectionRequest ? await issueHandoverCredential(job.collectionRequest, scheduledFor, session) : null;
    await audit(actor(admin), reassign ? "logistics.reassign" : "logistics.assign", { type: "LogisticsRequest", id: job._id }, `${job.reference} → ${partner.name}`, { scheduledFor }, session);
    return code;
  });

  const when = formatDate(scheduledFor, true);
  await notify({
    userId: job.customer.toString(),
    type: "logistics.assigned",
    title: job.type === "pickup" ? `Pickup booked for ${when}` : `Delivery booked for ${when}`,
    body:
      job.type === "pickup"
        ? `${partner.name} will pick up your belongings around ${when}. Their number is ${partner.phone}. Have everything packed and labelled.`
        : `${partner.name} will deliver your belongings around ${when}. Their number is ${partner.phone}. Check everything when it arrives, then confirm on your booking page.`,
    link: `/customer/bookings/${job.booking}`,
  });
  const pu = await providerUser(job.provider);
  if (pu) {
    await notify({
      userId: pu,
      type: "logistics.assigned",
      title: job.type === "pickup" ? `Incoming pickup (${booking.reference})` : `Driver collecting for delivery (${booking.reference})`,
      body:
        job.type === "pickup"
          ? `${partner.name} will bring the customer's belongings around ${when}. Confirm receipt and check every item in.`
          : `${partner.name} will collect items for delivery around ${when}. Release them only against the driver's hand-over code.`,
      link: job.type === "pickup" ? `/provider/bookings/${job.booking}` : `/provider/collections/${job.collectionRequest}`,
    });
  }
  if (handover) {
    // No-op until an SMS provider is configured; admins can also read the code on the job page.
    await smsProvider()
      .send(partner.phone, `STORESPACE hand-over code for ${job.reference}: ${handover.code}. Give it to the storage provider when you collect. Valid until ${formatDate(handover.expiresAt, true)}.`)
      .catch(() => undefined);
  }
  const address = job.address as { area?: string; city?: string };
  return { warning: coversAddress(partner.coverageAreas ?? [], address) ? undefined : `${partner.name} doesn't list ${address.area ?? address.city} in their coverage areas.` };
}

/** Pickup: the partner has the belongings and is on the way to the facility. */
export async function markInTransit(admin: SessionUser, id: string, input: { note?: string }) {
  await connectDB();
  const job = await loadJob(id, { type: "pickup" });
  if (!job) throw notFound("Pickup not found");
  await transition(job, ["assigned"], "in_transit", admin.id, input.note ?? "Collected from the customer", { inTransitAt: new Date() });
  await audit(actor(admin), "logistics.in_transit", { type: "LogisticsRequest", id: job._id }, job.reference);
  await notify({ userId: job.customer.toString(), type: "logistics.in_transit", title: `Picked up (${job.reference})`, body: "Your belongings have been collected and are on their way to the storage facility.", link: `/customer/bookings/${job.booking}`, email: false });
}

/**
 * Pickup: dropped at the facility; the provider still confirms receipt.
 * Return delivery: handed to the customer; items become `returned`.
 */
export async function markDelivered(admin: SessionUser, id: string, input: { note?: string }) {
  await connectDB();
  const job = await loadJob(id);
  if (!job) throw notFound("Logistics request not found");
  if (job.type === "pickup") {
    await transition(job, ["assigned", "in_transit"], "delivered", admin.id, input.note ?? "Dropped at the facility", { deliveredAt: new Date() });
    await audit(actor(admin), "logistics.delivered", { type: "LogisticsRequest", id: job._id }, job.reference);
    const pu = await providerUser(job.provider);
    if (pu) await notify({ userId: pu, type: "logistics.delivered", title: `Pickup delivered (${job.reference})`, body: "The logistics partner says the customer's belongings were dropped at your facility. Confirm receipt and check each item in.", link: `/provider/bookings/${job.booking}` });
    return;
  }
  await withTransaction(async (session) => {
    const at = await transition(job, ["in_transit"], "delivered", admin.id, input.note ?? "Delivered to the customer", { deliveredAt: new Date() }, session);
    await markItemsReturned(job, admin.id, at, session);
    await audit(actor(admin), "logistics.delivered", { type: "LogisticsRequest", id: job._id }, job.reference, undefined, session);
  });
  await notify({
    userId: job.customer.toString(),
    type: "logistics.delivered",
    title: `Delivered (${job.reference})`,
    body: "The logistics partner says your belongings were delivered. Please confirm on your booking page. If anything is missing or damaged, report it straight away.",
    link: `/customer/bookings/${job.booking}`,
  });
}

async function markItemsReturned(job: Job, by: string, at: Date, session: ClientSession) {
  const req = await CollectionRequest.findById(job.collectionRequest).select("items").session(session).lean();
  if (!req) return;
  await InventoryRecord.updateMany(
    { _id: { $in: req.items }, status: "released" },
    { $set: { status: "returned" }, $push: { history: { status: "returned", at, by, note: `Delivered (${job.reference})` } } },
    { session },
  );
  await settleBookingIfEmpty(job.booking, by, session, at);
}

export async function completeLogistics(admin: SessionUser, id: string, input: { note?: string }) {
  await connectDB();
  const job = await loadJob(id);
  if (!job) throw notFound("Logistics request not found");
  await transition(job, ["delivered"], "completed", admin.id, input.note ?? "Closed by STORESPACE", { completedAt: new Date() });
  await audit(actor(admin), "logistics.complete", { type: "LogisticsRequest", id: job._id }, job.reference);
}

/** Before anything has moved. A return delivery's collection is cancelled and the items stay in storage. */
export async function cancelLogistics(admin: SessionUser, id: string, input: z.output<typeof cancelLogisticsSchema>) {
  await connectDB();
  const job = await loadJob(id);
  if (!job) throw notFound("Logistics request not found");
  await withTransaction(async (session) => {
    await transition(job, ["requested", "assigned"], "cancelled", admin.id, input.reason, { cancelledAt: new Date(), cancellationReason: input.reason }, session);
    if (job.type === "return_delivery" && job.collectionRequest) await cancelCollectionForLogistics(job.collectionRequest, admin.id, input.reason, session);
    await audit(actor(admin), "logistics.cancel", { type: "LogisticsRequest", id: job._id }, job.reference, { reason: input.reason, feeKobo: job.feeKobo }, session);
  });
  await notify({
    userId: job.customer.toString(),
    type: "logistics.cancelled",
    title: `${job.type === "pickup" ? "Pickup" : "Delivery"} cancelled (${job.reference})`,
    body: `STORESPACE cancelled your ${kind(job.type)}: "${input.reason}". ${job.type === "pickup" ? "Your storage booking is still active, and you can drop your belongings off yourself." : "Your items are still in storage."} We'll contact you about the transport fee.`,
    link: `/customer/bookings/${job.booking}`,
  });
  const pu = await providerUser(job.provider);
  if (pu) await notify({ userId: pu, type: "logistics.cancelled", title: `${job.type === "pickup" ? "Pickup" : "Delivery"} cancelled (${job.reference})`, body: input.reason, link: `/provider/bookings/${job.booking}`, email: false });
}

// ---------------------------------------------------------------- Provider and customer confirmations

/** Provider: the pickup arrived. Checking items in also does this automatically. */
export async function confirmPickupReceived(ctx: ProviderCtx, id: string) {
  await connectDB();
  const job = await loadJob(id, { provider: ctx.profile._id, type: "pickup" });
  if (!job) throw notFound("Pickup not found");
  await transition(job, ["assigned", "in_transit", "delivered"], "completed", ctx.user.id, "Receipt confirmed by the provider", { completedAt: new Date(), confirmedBy: ctx.user.id, ...(job.deliveredAt ? {} : { deliveredAt: new Date() }) });
  await audit(actor(ctx.user), "logistics.received", { type: "LogisticsRequest", id: job._id }, job.reference);
  await notify({ userId: job.customer.toString(), type: "logistics.received", title: "Your belongings arrived", body: "The storage provider confirmed your belongings arrived. They're recording each item; you'll see them on your booking page with their condition.", link: `/customer/bookings/${job.booking}` });
}

/** Customer: the delivery arrived. */
export async function confirmDeliveryReceived(user: SessionUser, id: string) {
  await connectDB();
  const job = await loadJob(id, { customer: user.id, type: "return_delivery" });
  if (!job) throw notFound("Delivery not found");
  await withTransaction(async (session) => {
    const at = await transition(job, ["in_transit", "delivered"], "completed", user.id, "Receipt confirmed by the customer", { completedAt: new Date(), confirmedBy: user.id, ...(job.deliveredAt ? {} : { deliveredAt: new Date() }) }, session);
    await markItemsReturned(job, user.id, at, session);
    await audit(actor(user), "logistics.received", { type: "LogisticsRequest", id: job._id }, job.reference, undefined, session);
  });
}

/** Customer: change the preferred pickup day before a partner is assigned. */
export async function reschedulePickup(user: SessionUser, id: string, input: z.output<typeof reschedulePickupSchema>) {
  await connectDB();
  const job = await loadJob(id, { customer: user.id, type: "pickup" });
  if (!job) throw notFound("Pickup not found");
  if (job.status !== "requested") throw conflict("A partner is already booked. Contact STORESPACE to change the day.");
  const booking = await Booking.findById(job.booking).select("startDate endDate").lean();
  const day = parseDateOnly(input.date);
  const earliest = booking && booking.startDate > lagosToday() ? booking.startDate : lagosToday();
  if (!booking || !day || day < earliest || day > booking.endDate) throw badRequest(`Choose a day between ${formatDate(earliest)} and ${formatDate(booking?.endDate)}`, [{ path: "date", message: "Outside your booking" }]);
  const res = await LogisticsRequest.updateOne({ _id: job._id, status: "requested" }, { $set: { preferredDate: day }, $push: { history: { status: "requested", at: new Date(), by: user.id, note: `Preferred day changed to ${input.date}` } } });
  if (res.modifiedCount !== 1) throw conflict("This pickup just changed. Refresh the page.");
  await Booking.updateOne({ _id: job.booking }, { pickupPreferredDate: day });
}

// ---------------------------------------------------------------- Queries

export async function listLogisticsForAdmin(filter: { status?: LogisticsStatus; type?: LogisticsType; q?: string }, page = 1, pageSize = 25) {
  await connectDB();
  const q: Record<string, unknown> = { status: filter.status ?? { $ne: "awaiting_payment" } };
  if (filter.type) q.type = filter.type;
  if (filter.q) q.reference = new RegExp(`^${escapeRegex(filter.q.trim().toUpperCase())}`);
  const [items, total, counts] = await Promise.all([
    LogisticsRequest.find(q)
      .select("reference type status preferredDate scheduledFor address.area address.city feeKobo partner booking customer createdAt")
      .populate("partner", "name")
      .populate("booking", "reference")
      .populate("customer", "name")
      .sort({ preferredDate: 1, createdAt: 1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    LogisticsRequest.countDocuments(q),
    LogisticsRequest.aggregate<{ _id: LogisticsStatus; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
  ]);
  return { items, total, pageSize, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) as Partial<Record<LogisticsStatus, number>> };
}

/** Admin job page. Shows the hand-over code for an assigned return delivery; every view of it is audited. */
export async function getLogisticsForAdmin(admin: SessionUser, id: string) {
  await connectDB();
  const job = await LogisticsRequest.findById(id)
    .populate("partner", "name phone contactName coverageAreas")
    .populate("booking", "reference startDate endDate status")
    .populate("customer", "name phone email")
    .populate("provider", "displayName phone")
    .populate("location", "name addressLine area city")
    .populate("history.by", "name role")
    .lean();
  if (!job) return null;
  const collection = job.collectionRequest ? await CollectionRequest.findById(job.collectionRequest).select("reference status items collectorName").lean() : null;
  const items = collection ? await InventoryRecord.find({ _id: { $in: collection.items } }).select("inventoryRef name quantity status").lean() : [];
  let handover: Awaited<ReturnType<typeof handoverCodeFor>> = null;
  if (job.type === "return_delivery" && job.status === "assigned" && job.collectionRequest) {
    handover = await handoverCodeFor(job.collectionRequest);
    if (handover) await audit(actor(admin), "logistics.view_handover_code", { type: "LogisticsRequest", id: job._id }, job.reference);
  }
  return { job, collection, items, handover };
}
