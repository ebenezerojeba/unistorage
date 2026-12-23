import "server-only";
import type { Types } from "mongoose";
import { connectDB, withTransaction } from "@/lib/db";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { reference } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { audit } from "@/modules/admin/audit";
import type { SessionUser } from "@/modules/auth/session";
import { Booking } from "@/modules/booking/model";
import { InventoryRecord } from "@/modules/inventory/model";
import { notify, notifyAdmins } from "@/modules/notification/service";
import { Payment } from "@/modules/payment/model";
import { ProviderProfile } from "@/modules/provider/model";
import { User } from "@/modules/user/model";
import { DISPUTE_CATEGORY_LABELS, MAX_OPEN_DISPUTES_PER_BOOKING, OPEN_DISPUTE_STATUSES, type DisputeCategory, type DisputeStatus } from "./constants";
import { Dispute } from "./model";
import type { OpenDisputeInput } from "./schemas";

/** Who is acting: a customer, a provider (with their profile id) or an admin. */
export type DisputeActor = { user: SessionUser; providerId?: string };

const LIST_FIELDS = "reference booking raisedByRole category subject status refundIssuedKobo createdAt updatedAt resolvedAt";

async function partyUserIds(d: { customer: Types.ObjectId; provider: Types.ObjectId }) {
  const p = await ProviderProfile.findById(d.provider).select("user").lean();
  return { customer: d.customer.toString(), provider: p?.user.toString() };
}

/**
 * A customer or provider reports a problem with a booking they're part of.
 * Only bookings that were paid for (so there's something to look into); at
 * most MAX_OPEN_DISPUTES_PER_BOOKING open at once. While a dispute is open
 * the booking's payments are held out of provider settlements.
 */
export async function openDispute(actor: DisputeActor, bookingId: string, input: OpenDisputeInput) {
  const role = actor.user.role;
  if (role !== "customer" && role !== "provider") throw forbidden();
  await rateLimit(`dispute:open:${actor.user.id}`, 5, 24 * 3600);
  const created = await withTransaction(async (session) => {
    const owner = role === "customer" ? { customer: actor.user.id } : { provider: actor.providerId };
    const booking = await Booking.findOne({ _id: bookingId, ...owner }).select("reference customer provider status paymentState").session(session);
    if (!booking) throw notFound("Booking not found");
    if (booking.paymentState === "unpaid") throw badRequest("You can report a problem once the booking has been paid for");
    // Locks the booking for concurrent reports, so the open-dispute limit holds.
    await Booking.updateOne({ _id: booking._id }, { $inc: { inventoryLock: 1 } }, { session });
    const open = await Dispute.countDocuments({ booking: booking._id, status: { $in: OPEN_DISPUTE_STATUSES } }).session(session);
    if (open >= MAX_OPEN_DISPUTES_PER_BOOKING) throw conflict("This booking already has open problem reports. Add to one of those instead.");
    const items = [...new Set(input.items)];
    if (items.length) {
      const found = await InventoryRecord.countDocuments({ _id: { $in: items }, booking: booking._id }).session(session);
      if (found !== items.length) throw badRequest("Some of those items aren't part of this booking", [{ path: "items", message: "Choose items from this booking" }]);
    }
    const [d] = await Dispute.create(
      [
        {
          reference: reference("DSP"),
          booking: booking._id,
          raisedBy: actor.user.id,
          raisedByRole: role,
          customer: booking.customer,
          provider: booking.provider,
          category: input.category,
          subject: input.subject,
          description: input.description,
          inventoryRecords: items,
          status: "open",
        },
      ],
      { session },
    );
    await audit({ id: actor.user.id, role }, "dispute.open", { type: "Dispute", id: d!._id }, `${d!.reference} on ${booking.reference}: ${input.subject}`, { category: input.category }, session);
    return { dispute: d!, bookingRef: booking.reference };
  });
  const d = created.dispute;
  const parties = await partyUserIds(d);
  const other = role === "customer" ? parties.provider : parties.customer;
  if (other) {
    await notify({
      userId: other,
      type: "dispute.opened",
      title: `Problem reported on ${created.bookingRef}`,
      body: `${role === "customer" ? "The customer" : "The provider"} reported: "${d.subject}". STORESPACE will look into it. You can reply on the report.`,
      link: role === "customer" ? `/provider/disputes/${d._id}` : `/customer/disputes/${d._id}`,
    });
  }
  await notifyAdmins({ type: "dispute.opened", title: `New dispute ${d.reference}`, body: `${DISPUTE_CATEGORY_LABELS[d.category as DisputeCategory]} on ${created.bookingRef}: ${d.subject}`, link: `/admin/disputes/${d._id}` });
  return { id: d._id.toString(), reference: d.reference };
}

/** Load a dispute if the actor may see it: either party, or any admin. */
async function loadForActor(actor: DisputeActor, disputeId: string) {
  const d = await Dispute.findById(disputeId);
  if (!d) throw notFound("Report not found");
  const r = actor.user.role;
  const allowed = r === "admin" || (r === "customer" && d.customer.toString() === actor.user.id) || (r === "provider" && !!actor.providerId && d.provider.toString() === actor.providerId);
  if (!allowed) throw notFound("Report not found");
  return d;
}

/** Add to the conversation. Both parties and STORESPACE see every message. */
export async function addDisputeMessage(actor: DisputeActor, disputeId: string, body: string) {
  await connectDB();
  await rateLimit(`dispute:msg:${actor.user.id}`, 30, 3600);
  const d = await loadForActor(actor, disputeId);
  const role = actor.user.role;
  const res = await Dispute.updateOne(
    { _id: d._id, status: { $in: OPEN_DISPUTE_STATUSES } },
    { $push: { messages: { author: actor.user.id, authorRole: role, body, at: new Date() } } },
  );
  if (res.modifiedCount === 0) throw conflict("This report is closed. Open a new one if the problem continues.");
  const parties = await partyUserIds(d);
  const recipients = [
    role !== "customer" ? { id: parties.customer, link: `/customer/disputes/${d._id}` } : null,
    role !== "provider" && parties.provider ? { id: parties.provider, link: `/provider/disputes/${d._id}` } : null,
  ].filter(Boolean) as { id: string; link: string }[];
  const who = role === "admin" ? "STORESPACE" : role === "customer" ? "The customer" : "The provider";
  for (const r of recipients) await notify({ userId: r.id, type: "dispute.message", title: `New reply on ${d.reference}`, body: `${who} replied about "${d.subject}".`, link: r.link, email: false });
  if (role !== "admin") await notifyAdmins({ type: "dispute.message", title: `Reply on ${d.reference}`, body: `${who}: ${body.slice(0, 140)}`, link: `/admin/disputes/${d._id}` });
}

async function closeOrMove(admin: SessionUser, disputeId: string, from: DisputeStatus[], to: DisputeStatus, set: Record<string, unknown>, note: string) {
  await connectDB();
  const d = await Dispute.findOneAndUpdate(
    { _id: disputeId, status: { $in: from } },
    { $set: { status: to, ...set }, $push: { messages: { author: admin.id, authorRole: "admin", body: note, at: new Date() } } },
    { returnDocument: "after" },
  );
  if (!d) throw (await Dispute.exists({ _id: disputeId })) ? conflict(`This report can't be moved to ${to} from its current status`) : notFound("Report not found");
  await audit({ id: admin.id, role: "admin" }, `dispute.${to}`, { type: "Dispute", id: d._id }, `${d.reference}: ${note}`.slice(0, 500));
  const parties = await partyUserIds(d);
  const title = to === "investigating" ? `We're looking into ${d.reference}` : to === "resolved" ? `${d.reference} is resolved` : `${d.reference} was closed`;
  for (const [uid, link] of [
    [parties.customer, `/customer/disputes/${d._id}`],
    [parties.provider, `/provider/disputes/${d._id}`],
  ] as const) {
    if (uid) await notify({ userId: uid, type: `dispute.${to}`, title, body: note, link });
  }
  return d;
}

export function investigateDispute(admin: SessionUser, disputeId: string) {
  return closeOrMove(admin, disputeId, ["open"], "investigating", { investigatingAt: new Date() }, "STORESPACE is looking into this report.");
}

/** Close with an outcome. Any refund is issued separately from the payments listed on the report (and linked to it). */
export function resolveDispute(admin: SessionUser, disputeId: string, resolution: string) {
  return closeOrMove(admin, disputeId, ["open", "investigating"], "resolved", { resolution, resolvedBy: admin.id, resolvedAt: new Date() }, `Resolved: ${resolution}`);
}

export function rejectDispute(admin: SessionUser, disputeId: string, reason: string) {
  return closeOrMove(admin, disputeId, ["open", "investigating"], "rejected", { resolution: reason, resolvedBy: admin.id, resolvedAt: new Date() }, `Closed without action: ${reason}`);
}

// ---------------------------------------------------------------- Queries

export async function listDisputes(scope: { customer?: string; provider?: string; booking?: string; status?: DisputeStatus }, page = 1, pageSize = 25) {
  await connectDB();
  const q: Record<string, unknown> = {};
  if (scope.customer) q.customer = scope.customer;
  if (scope.provider) q.provider = scope.provider;
  if (scope.booking) q.booking = scope.booking;
  if (scope.status) q.status = scope.status;
  const [items, total] = await Promise.all([
    Dispute.find(q).select(LIST_FIELDS).populate("booking", "reference").sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Dispute.countDocuments(q),
  ]);
  return { items, total, pageSize };
}

export async function disputeCounts() {
  await connectDB();
  const rows = await Dispute.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
  return Object.fromEntries(rows.map((r) => [r._id, r.n])) as Record<string, number>;
}

/**
 * A dispute as the actor may see it. Message authors are shown by role and
 * first name; neither party sees the other's contact details here.
 * Admins also get the booking's payments, to issue a refund from the report.
 */
export async function getDispute(actor: DisputeActor, disputeId: string) {
  await connectDB();
  const d = await loadForActor(actor, disputeId).catch(() => null);
  if (!d) return null;
  const isAdmin = actor.user.role === "admin";
  type Msg = { author: Types.ObjectId; authorRole: string; body: string; at: Date };
  const messages = d.messages as unknown as Msg[];
  const authorIds = [...new Set([d.raisedBy.toString(), ...messages.map((m) => m.author.toString()), d.customer.toString()])];
  const [users, booking, provider, items, payments] = await Promise.all([
    User.find({ _id: { $in: authorIds } }).select("name email").lean(),
    Booking.findById(d.booking).select("reference status startDate endDate").lean(),
    ProviderProfile.findById(d.provider).select("displayName").lean(),
    InventoryRecord.find({ _id: { $in: d.inventoryRecords } }).select("inventoryRef name status condition").lean(),
    isAdmin ? Payment.find({ booking: d.booking, processedAt: { $ne: null } }).select("reference purpose amountKobo storageAmountKobo logisticsAmountKobo refundedKobo refunds status settlement paidAt").sort({ paidAt: 1 }).lean() : Promise.resolve([]),
  ]);
  const byId = new Map(users.map((u) => [u._id.toString(), u]));
  const first = (id: string) => byId.get(id)?.name.split(" ")[0] ?? "User";
  const authorLabel = (id: string, role: string) => (role === "admin" ? "STORESPACE" : role === "provider" ? (provider?.displayName ?? "Provider") : isAdmin ? (byId.get(id)?.name ?? "Customer") : first(id));
  return {
    id: d._id.toString(),
    reference: d.reference,
    status: d.status,
    category: d.category as DisputeCategory,
    subject: d.subject,
    description: d.description,
    raisedByRole: d.raisedByRole,
    raisedBy: authorLabel(d.raisedBy.toString(), d.raisedByRole),
    resolution: d.resolution,
    resolvedAt: d.resolvedAt,
    refundIssuedKobo: d.refundIssuedKobo,
    createdAt: (d as unknown as { createdAt: Date }).createdAt,
    booking: booking ? { id: booking._id.toString(), reference: booking.reference, status: booking.status, startDate: booking.startDate, endDate: booking.endDate } : null,
    provider: provider ? { id: provider._id.toString(), displayName: provider.displayName } : null,
    customer: isAdmin ? { id: d.customer.toString(), name: byId.get(d.customer.toString())?.name, email: byId.get(d.customer.toString())?.email } : null,
    items: items.map((i) => ({ id: i._id.toString(), inventoryRef: i.inventoryRef, name: i.name, status: i.status, condition: i.condition })),
    messages: messages.map((m) => ({ author: authorLabel(m.author.toString(), m.authorRole), role: m.authorRole, body: m.body, at: m.at })),
    payments,
  };
}
