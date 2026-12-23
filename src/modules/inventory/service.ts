import "server-only";
import { Types, type ClientSession } from "mongoose";
import type { z } from "zod";
import { connectDB, withTransaction } from "@/lib/db";
import { reference } from "@/lib/crypto";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { privateDownloadUrl, uploadBuffer } from "@/lib/cloudinary";
import { formatDate, humanize } from "@/lib/utils";
import { audit } from "@/modules/admin/audit";
import { notify, notifyAdmins } from "@/modules/notification/service";
import { Booking, BookingItem, type BookingStatus } from "@/modules/booking/model";
import { lagosToday } from "@/modules/booking/dates";
import { Subscription } from "@/modules/subscription/model";
import { LogisticsRequest } from "@/modules/logistics/model";
import { ProviderProfile } from "@/modules/provider/model";
import type { SessionUser } from "@/modules/auth/session";
import { InventoryRecord } from "./model";
import { MAX_ITEM_PHOTOS, NOTE_REQUIRED, PROVIDER_TRANSITIONS, TERMINAL_STATUSES, type InventoryStatus } from "./constants";
import type { checkInSchema, declareItemSchema, inventoryDetailsSchema, inventoryStatusSchema } from "./schemas";

/** Belongings can be added while the booking is paid and running. */
const STORABLE: BookingStatus[] = ["confirmed", "active"];
const MAX_RECORDS_PER_BOOKING = 200;

type ProviderCtx = { user: SessionUser; profile: { _id: Types.ObjectId } };
type HistoryEntry = { status: InventoryStatus; at: Date; by?: string; note?: string };
const entry = (status: InventoryStatus, by: string | undefined, note?: string, at = new Date()): HistoryEntry => ({ status, at, by, note });

/** Take the booking's inventory lock: concurrent writers to the same booking conflict and retry. */
async function lockBooking(bookingId: Types.ObjectId | string, session: ClientSession) {
  await Booking.updateOne({ _id: bookingId }, { $inc: { inventoryLock: 1 } }, { session });
}

/**
 * Work out which booked unit an item goes into and, for per-item units, make
 * sure the customer isn't storing more than they paid for. Whole spaces hold
 * whatever fits, so they have no count.
 */
async function resolveBookingItem(
  booking: { _id: Types.ObjectId },
  bookingItemId: string | undefined,
  quantity: number,
  session: ClientSession,
  excludeRecord?: Types.ObjectId,
) {
  const items = await BookingItem.find({ booking: booking._id }).session(session).lean();
  let bi = bookingItemId ? items.find((i) => i._id.equals(bookingItemId)) : items.length === 1 ? items[0] : undefined;
  if (bookingItemId && !bi) throw badRequest("Choose one of the units in this booking", [{ path: "bookingItem", message: "Not part of this booking" }]);
  if (!bi) {
    if (items.every((i) => i.planSnapshot.kind === "space")) bi = items[0];
    else throw badRequest("Choose which booked unit this item goes into", [{ path: "bookingItem", message: "Choose a unit" }]);
  }
  if (bi!.planSnapshot.kind === "item") {
    const used = await InventoryRecord.aggregate<{ n: number }>([
      { $match: { bookingItem: bi!._id, status: { $nin: TERMINAL_STATUSES }, ...(excludeRecord ? { _id: { $ne: excludeRecord } } : {}) } },
      { $group: { _id: null, n: { $sum: "$quantity" } } },
    ]).session(session);
    const n = used[0]?.n ?? 0;
    if (n + quantity > bi!.quantity) {
      throw conflict(`This booking covers ${bi!.quantity} × ${bi!.planSnapshot.name}, and ${n} ${n === 1 ? "is" : "are"} already recorded. Book more space for extra items.`, [
        { path: "quantity", message: `At most ${Math.max(0, bi!.quantity - n)} more` },
      ]);
    }
  }
  return bi!._id;
}

async function assertRecordLimit(bookingId: Types.ObjectId, session: ClientSession) {
  if ((await InventoryRecord.countDocuments({ booking: bookingId }).session(session)) >= MAX_RECORDS_PER_BOOKING) {
    throw conflict(`A booking can have at most ${MAX_RECORDS_PER_BOOKING} inventory records. Group similar items together.`);
  }
}

async function newInventoryRef(session: ClientSession) {
  for (let i = 0; i < 5; i++) {
    const ref = reference("INV", 8);
    if (!(await InventoryRecord.exists({ inventoryRef: ref }).session(session))) return ref;
  }
  throw new Error("Could not allocate an inventory reference");
}

// ---------------------------------------------------------------- Customer

/** Customer tells the provider what they're bringing. Creates an `expected` record. */
export async function declareExpectedItem(user: SessionUser, bookingId: string, input: z.output<typeof declareItemSchema>) {
  const [rec] = await declareExpectedItems(user, bookingId, [input], { aiAssisted: false });
  return rec!;
}

/**
 * Several items at once, all or nothing. `aiAssisted` marks descriptions that
 * started as an AI draft from photos; the route only accepts those once the
 * customer has confirmed them, and the provider sees the label at check-in.
 */
export async function declareExpectedItems(user: SessionUser, bookingId: string, inputs: z.output<typeof declareItemSchema>[], opts: { aiAssisted: boolean }) {
  await connectDB();
  const booking = await Booking.findOne({ _id: bookingId, customer: user.id }).lean();
  if (!booking) throw notFound("Booking not found");
  if (!STORABLE.includes(booking.status)) throw conflict("You can list your items once the booking is paid and confirmed");
  if (lagosToday() > booking.endDate) throw conflict("This booking has ended");
  return withTransaction(async (session) => {
    await lockBooking(booking._id, session);
    const created = [];
    for (const input of inputs) {
      await assertRecordLimit(booking._id, session);
      const bookingItem = await resolveBookingItem(booking, input.bookingItem, input.quantity, session);
      const [rec] = await InventoryRecord.create(
        [
          {
            inventoryRef: await newInventoryRef(session),
            booking: booking._id,
            bookingReference: booking.reference,
            bookingItem,
            customer: booking.customer,
            provider: booking.provider,
            location: booking.location,
            name: input.name,
            category: input.category,
            description: input.description,
            quantity: input.quantity,
            status: "expected",
            createdByRole: "customer",
            aiAssisted: opts.aiAssisted,
            history: [entry("expected", user.id, opts.aiAssisted ? "Listed by the customer from an AI photo description they checked" : "Listed by the customer")],
          },
        ],
        { session },
      );
      created.push(rec!);
    }
    return created;
  });
}

/** Customer removes an item they listed, if it hasn't arrived yet. */
export async function removeExpectedItem(user: SessionUser, recordId: string) {
  await connectDB();
  const res = await InventoryRecord.deleteOne({ _id: recordId, customer: user.id, status: "expected", createdByRole: "customer" });
  if (res.deletedCount === 0) {
    const exists = await InventoryRecord.exists({ _id: recordId, customer: user.id });
    if (!exists) throw notFound("Item not found");
    throw conflict("This item has already been checked in, so it can't be removed");
  }
}

// ---------------------------------------------------------------- Provider

/**
 * Record an item that physically arrived: from a customer's expected record
 * or as a new record. Condition is recorded now and can't be edited later.
 * The first check-in makes the booking active.
 */
export async function checkInItem(ctx: ProviderCtx, bookingId: string, input: z.output<typeof checkInSchema>) {
  await connectDB();
  const booking = await Booking.findOne({ _id: bookingId, provider: ctx.profile._id, confirmedAt: { $ne: null } }).lean();
  if (!booking) throw notFound("Booking not found");
  if (!STORABLE.includes(booking.status)) throw conflict(`Items can't be checked in: this booking is ${humanize(booking.status).toLowerCase()}`);
  if (lagosToday() < booking.startDate) throw conflict(`This booking starts on ${formatDate(booking.startDate)}. Check items in from then.`);
  if (lagosToday() > booking.endDate) throw conflict("This booking has ended, so new items can't be checked in");

  const now = new Date();
  const toStorage = !!input.storageSlot;
  const history = [entry("received", ctx.user.id, `Condition: ${input.condition}`, now), ...(toStorage ? [entry("in_storage", ctx.user.id, `Slot ${input.storageSlot}`, now)] : [])];
  const fields = {
    name: input.name,
    category: input.category,
    description: input.description,
    quantity: input.quantity,
    condition: input.condition,
    conditionNotes: input.conditionNotes,
    dimensionsCm: input.dimensionsCm,
    weightKg: input.weightKg,
    storageSlot: input.storageSlot,
    status: (toStorage ? "in_storage" : "received") as InventoryStatus,
    receivedAt: now,
    receivedBy: ctx.user.id,
  };

  const rec = await withTransaction(async (session) => {
    await lockBooking(booking._id, session);
    let record;
    if (input.expectedId) {
      const expected = await InventoryRecord.findOne({ _id: input.expectedId, booking: booking._id, status: "expected" }).session(session);
      if (!expected) throw conflict("That item has already been checked in or was removed by the customer. Refresh the page.");
      const bookingItem = await resolveBookingItem(booking, input.bookingItem ?? expected.bookingItem?.toString(), input.quantity, session, expected._id);
      expected.set({ ...fields, bookingItem });
      expected.history.push(...history);
      record = await expected.save({ session });
    } else {
      await assertRecordLimit(booking._id, session);
      const bookingItem = await resolveBookingItem(booking, input.bookingItem, input.quantity, session);
      [record] = await InventoryRecord.create(
        [
          {
            ...fields,
            inventoryRef: await newInventoryRef(session),
            booking: booking._id,
            bookingReference: booking.reference,
            bookingItem,
            customer: booking.customer,
            provider: booking.provider,
            location: booking.location,
            createdByRole: "provider",
            history,
          },
        ],
        { session },
      );
    }
    if (booking.status === "confirmed") {
      await Booking.updateOne({ _id: booking._id, status: "confirmed" }, { status: "active", activatedAt: now }, { session });
    }
    // Receiving items proves a platform pickup arrived.
    await LogisticsRequest.updateMany(
      { booking: booking._id, type: "pickup", status: { $in: ["assigned", "in_transit", "delivered"] } },
      { $set: { status: "completed", completedAt: now, confirmedBy: ctx.user.id }, $push: { history: { status: "completed", at: now, by: ctx.user.id, note: "Items checked in by the provider" } } },
      { session },
    );
    await audit({ id: ctx.user.id, role: "provider" }, "inventory.check_in", { type: "InventoryRecord", id: record!._id }, `${record!.inventoryRef} checked in for ${booking.reference}`, { condition: input.condition, quantity: input.quantity }, session);
    return record!;
  });

  await notify({
    userId: booking.customer.toString(),
    type: "inventory.checked_in",
    title: `Checked in: ${rec.name}`,
    body: `${rec.quantity} × ${rec.name} (${rec.inventoryRef}) arrived at the storage facility. Condition recorded as "${rec.condition}"${rec.conditionNotes ? `: ${rec.conditionNotes}` : ""}. If this doesn't match what you handed over, report it from your booking page.`,
    link: `/customer/bookings/${booking._id}`,
  });
  return rec;
}

async function loadProviderRecord(ctx: ProviderCtx, recordId: string) {
  const rec = await InventoryRecord.findOne({ _id: recordId, provider: ctx.profile._id });
  if (!rec) throw notFound("Item not found");
  return rec;
}

/** Shelf, measurements and notes. The condition recorded at check-in stays as evidence. */
export async function updateInventoryDetails(ctx: ProviderCtx, recordId: string, input: z.output<typeof inventoryDetailsSchema>) {
  await connectDB();
  const rec = await loadProviderRecord(ctx, recordId);
  if (TERMINAL_STATUSES.includes(rec.status) || rec.status === "expected") throw conflict("Only items in your care can be edited");
  const set: Record<string, unknown> = {};
  for (const k of ["description", "conditionNotes", "dimensionsCm", "weightKg", "storageSlot"] as const) if (input[k] !== undefined) set[k] = input[k];
  if (Object.keys(set).length === 0) return rec;
  const updated = await InventoryRecord.findOneAndUpdate({ _id: rec._id, status: { $nin: [...TERMINAL_STATUSES, "expected"] } }, { $set: set }, { returnDocument: "after" });
  if (!updated) throw conflict("This item changed while you were editing. Refresh and try again.");
  await audit({ id: ctx.user.id, role: "provider" }, "inventory.update", { type: "InventoryRecord", id: rec._id }, `${rec.inventoryRef} details updated`, { fields: Object.keys(set) });
  return updated;
}

export async function changeInventoryStatus(ctx: ProviderCtx, recordId: string, input: z.output<typeof inventoryStatusSchema>) {
  await connectDB();
  const rec = await loadProviderRecord(ctx, recordId);
  const from = rec.status as InventoryStatus;
  const to = input.status;
  if (from === to) return rec;
  if (!PROVIDER_TRANSITIONS[from].includes(to)) {
    throw conflict(
      from === "collection_requested"
        ? "This item is part of a collection request. Approve, reject or complete the collection instead."
        : `An item can't go from "${humanize(from)}" to "${humanize(to)}"`,
    );
  }
  if (NOTE_REQUIRED.includes(to) && (input.note?.length ?? 0) < 5) throw badRequest("Explain what happened; the customer will see this note", [{ path: "note", message: "Add a note" }]);
  const now = new Date();
  const updated = await InventoryRecord.findOneAndUpdate(
    { _id: rec._id, status: from },
    { $set: { status: to, ...(to === "in_storage" && input.storageSlot ? { storageSlot: input.storageSlot } : {}) }, $push: { history: entry(to, ctx.user.id, input.note, now) } },
    { returnDocument: "after" },
  );
  if (!updated) throw conflict("This item changed while you were updating it. Refresh and try again.");
  await audit({ id: ctx.user.id, role: "provider" }, "inventory.status", { type: "InventoryRecord", id: rec._id }, `${rec.inventoryRef}: ${from} → ${to}`, { note: input.note });

  if (to === "damaged" || to === "missing" || (from === "missing" && to === "in_storage")) {
    const title = to === "in_storage" ? `Found: ${rec.name}` : `${to === "damaged" ? "Damage reported" : "Item missing"}: ${rec.name}`;
    const body =
      to === "in_storage"
        ? `${rec.name} (${rec.inventoryRef}) was reported missing and has now been found and put back in storage.`
        : `The provider marked ${rec.name} (${rec.inventoryRef}) as ${to}: "${input.note}". STORESPACE has been told. You can follow this up from your booking page.`;
    await notify({ userId: rec.customer.toString(), type: `inventory.${to}`, title, body, link: `/customer/bookings/${rec.booking}` });
    if (to !== "in_storage") await notifyAdmins({ type: `inventory.${to}`, title: `${title} (${rec.bookingReference})`, body, link: `/admin/bookings?q=${rec.bookingReference}`, email: to === "missing" });
  }
  return updated;
}

export async function addInventoryPhoto(ctx: ProviderCtx, recordId: string, file: { buffer: Buffer; ext: string; resourceType: "image" | "raw" }) {
  await connectDB();
  if (file.resourceType !== "image") throw badRequest("Upload a photo (JPG, PNG or WEBP)");
  const rec = await loadProviderRecord(ctx, recordId);
  if (rec.status === "expected" || TERMINAL_STATUSES.includes(rec.status)) throw conflict("Photos can be added to items in your care");
  if (rec.photos.length >= MAX_ITEM_PHOTOS) throw conflict(`An item can have at most ${MAX_ITEM_PHOTOS} photos`);
  const uploaded = await uploadBuffer(file.buffer, { folder: `inventory/${rec.booking}`, visibility: "private", resourceType: "image" });
  const photo = { publicId: uploaded.public_id, format: uploaded.format ?? file.ext, uploadedAt: new Date(), uploadedBy: ctx.user.id };
  // The array-length condition keeps the limit even when uploads race.
  const res = await InventoryRecord.updateOne({ _id: rec._id, [`photos.${MAX_ITEM_PHOTOS - 1}`]: { $exists: false } }, { $push: { photos: photo } });
  if (res.modifiedCount === 0) throw conflict(`An item can have at most ${MAX_ITEM_PHOTOS} photos`);
  await audit({ id: ctx.user.id, role: "provider" }, "inventory.photo", { type: "InventoryRecord", id: rec._id }, `Photo added to ${rec.inventoryRef}`);
  return { count: rec.photos.length + 1 };
}

/**
 * A short-lived signed URL for one photo, for the item's customer, its
 * provider, or an admin. Anyone else gets a 404.
 */
export async function inventoryPhotoUrl(viewer: SessionUser, recordId: string, index: number) {
  await connectDB();
  const rec = await InventoryRecord.findById(recordId).select("customer provider photos").lean();
  if (!rec) throw notFound();
  let allowed = viewer.role === "admin" || (viewer.role === "customer" && rec.customer.equals(viewer.id));
  if (!allowed && viewer.role === "provider") allowed = !!(await ProviderProfile.exists({ _id: rec.provider, user: viewer.id }));
  if (!allowed) throw notFound();
  const photo = rec.photos[index];
  if (!photo) throw notFound();
  return privateDownloadUrl(photo.publicId, photo.format, "image", 120);
}

// ---------------------------------------------------------------- After items leave

/**
 * Once nothing remains in storage, the booking is complete: the reserved
 * space is freed for other customers, items the customer listed but never
 * brought are cleared, and any remaining monthly charges stop.
 */
export async function settleBookingIfEmpty(bookingId: Types.ObjectId, actorId: string | undefined, session: ClientSession, now = new Date()) {
  const [present, everStored] = await Promise.all([
    InventoryRecord.countDocuments({ booking: bookingId, status: { $nin: [...TERMINAL_STATUSES, "expected"] } }).session(session),
    InventoryRecord.countDocuments({ booking: bookingId, status: { $in: TERMINAL_STATUSES } }).session(session),
  ]);
  if (present > 0 || everStored === 0) return { completed: false, subscriptionStopped: false };
  const res = await Booking.updateOne({ _id: bookingId, status: { $in: STORABLE } }, { status: "completed", completedAt: now }, { session });
  if (res.modifiedCount === 0) return { completed: false, subscriptionStopped: false };
  await BookingItem.updateMany({ booking: bookingId, reservationState: "reserved" }, { reservationState: "released" }, { session });
  await InventoryRecord.deleteMany({ booking: bookingId, status: "expected" }, { session });
  const sub = await Subscription.updateOne(
    { booking: bookingId, status: { $in: ["active", "pending_authorization"] } },
    { $set: { status: "cancelled", cancelledAt: now, ...(actorId ? { cancelledBy: actorId } : {}) }, $unset: { nextChargeAt: 1 } },
    { session },
  );
  return { completed: true, subscriptionStopped: sub.modifiedCount > 0 };
}

// ---------------------------------------------------------------- Queries

/** What leaves the service layer. Cloudinary ids never do: photos are fetched by index through an access-checked route. */
export type SafeInventoryRecord = {
  _id: Types.ObjectId;
  inventoryRef: string;
  booking: Types.ObjectId;
  bookingReference: string;
  bookingItem?: Types.ObjectId;
  name: string;
  category: string;
  description?: string;
  quantity: number;
  condition?: string;
  conditionNotes?: string;
  dimensionsCm?: { length?: number; width?: number; height?: number };
  weightKg?: number;
  storageSlot?: string;
  status: InventoryStatus;
  receivedAt?: Date;
  releasedAt?: Date;
  releasedTo?: string;
  collectionRequest?: Types.ObjectId;
  createdByRole: "customer" | "provider";
  history?: { status: InventoryStatus; at: Date; note?: string }[];
  location?: unknown;
  customer?: unknown;
  createdAt: Date;
  updatedAt: Date;
  photoCount: number;
};
export function toSafeRecord(r: { photos?: unknown[] | null } & Record<string, unknown>): SafeInventoryRecord {
  const { photos, ...rest } = r;
  return { ...rest, photoCount: photos?.length ?? 0 } as unknown as SafeInventoryRecord;
}

const LIST_FIELDS = "inventoryRef booking bookingReference bookingItem name category description quantity photos condition conditionNotes dimensionsCm weightKg storageSlot status receivedAt releasedAt releasedTo collectionRequest createdByRole aiAssisted createdAt updatedAt";

export async function listBookingInventory(bookingId: Types.ObjectId | string) {
  await connectDB();
  const recs = await InventoryRecord.find({ booking: bookingId }).select(`${LIST_FIELDS} history`).sort({ createdAt: 1 }).lean();
  return recs.map(toSafeRecord);
}

export async function listCustomerInventory(userId: string, filter: { status?: InventoryStatus }, page = 1, pageSize = 30) {
  await connectDB();
  const q = { customer: userId, ...(filter.status ? { status: filter.status } : {}) };
  const [items, total] = await Promise.all([
    InventoryRecord.find(q).select(LIST_FIELDS).populate("location", "name area").sort({ updatedAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    InventoryRecord.countDocuments(q),
  ]);
  return { items: items.map(toSafeRecord), total, pageSize };
}

export async function listProviderInventory(providerId: string, filter: { status?: InventoryStatus; q?: string }, page = 1, pageSize = 30) {
  await connectDB();
  const q: Record<string, unknown> = { provider: providerId, ...(filter.status ? { status: filter.status } : { status: { $ne: "expected" } }) };
  if (filter.q) {
    const term = filter.q.trim().toUpperCase();
    q.$or = [{ inventoryRef: term }, { bookingReference: term }];
  }
  const [items, total] = await Promise.all([
    InventoryRecord.find(q).select(LIST_FIELDS).populate("location", "name").populate("customer", "name").sort({ updatedAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    InventoryRecord.countDocuments(q),
  ]);
  return { items: items.map(toSafeRecord), total, pageSize };
}

/** Counts per status for a customer's or provider's dashboard. */
export async function inventoryCounts(filter: { customer?: string; provider?: string }) {
  await connectDB();
  const match: Record<string, unknown> = {};
  if (filter.customer) match.customer = new Types.ObjectId(filter.customer);
  if (filter.provider) match.provider = new Types.ObjectId(filter.provider);
  const rows = await InventoryRecord.aggregate<{ _id: InventoryStatus; n: number }>([{ $match: match }, { $group: { _id: "$status", n: { $sum: "$quantity" } } }]);
  return Object.fromEntries(rows.map((r) => [r._id, r.n])) as Partial<Record<InventoryStatus, number>>;
}
