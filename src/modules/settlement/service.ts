import "server-only";
import { Types, type ClientSession } from "mongoose";
import { connectDB, withTransaction } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { decrypt, reference } from "@/lib/crypto";
import { applyBps, formatNaira, type Kobo } from "@/lib/money";
import { audit } from "@/modules/admin/audit";
import { getSettings } from "@/modules/admin/settings";
import type { SessionUser } from "@/modules/auth/session";
import { Dispute } from "@/modules/dispute/model";
import { notify } from "@/modules/notification/service";
import { Payment } from "@/modules/payment/model";
import { ProviderProfile } from "@/modules/provider/model";
import { Settlement } from "./model";

const SETTLEABLE_STATUSES = ["success", "partially_refunded", "refunded"];
const OPEN_DISPUTES = ["open", "investigating"];
const DAY = 86_400_000;

type RefundRow = { _id: Types.ObjectId; amountKobo: number; status: string; portion?: string | null; clawbackSettlement?: Types.ObjectId | null };
type PaymentRow = {
  _id: Types.ObjectId;
  reference: string;
  booking: Types.ObjectId;
  purpose: string;
  paidAt: Date;
  storageAmountKobo: number;
  commissionBps: number;
  commissionKobo: number;
  providerEarningKobo: number;
  refunds: RefundRow[];
};

/** The storage part of processed refunds, capped at what the storage charge was. */
function storageRefunded(p: Pick<PaymentRow, "refunds" | "storageAmountKobo">): Kobo {
  const sum = p.refunds.filter((r) => r.status === "processed" && (r.portion ?? "storage") === "storage").reduce((s, r) => s + r.amountKobo, 0);
  return Math.min(sum, p.storageAmountKobo);
}

/** The provider's share of a storage refund: the refund less the commission STORESPACE gives back with it. */
export function providerShareOfRefund(refundKobo: Kobo, commissionBps: number): Kobo {
  return refundKobo - applyBps(refundKobo, commissionBps);
}

/** One payment's contribution to a payout. */
export function paymentLine(p: Pick<PaymentRow, "refunds" | "storageAmountKobo" | "commissionBps" | "commissionKobo" | "providerEarningKobo">) {
  const refundKobo = storageRefunded(p);
  const refundCommission = applyBps(refundKobo, p.commissionBps);
  return {
    grossKobo: p.storageAmountKobo,
    refundKobo,
    commissionKobo: p.commissionKobo - refundCommission,
    netKobo: p.providerEarningKobo - (refundKobo - refundCommission),
  };
}

/** Lagos end of day for a YYYY-MM-DD date. */
function endOfLagosDay(date: string) {
  return new Date(`${date}T23:59:59.999+01:00`);
}

/**
 * Payments that can go into a provider's next settlement, as of `periodEnd`:
 * paid at least `settlementHoldDays` ago, not already settled, with no
 * refund in flight, no open payment review and no open dispute on the booking.
 * Also returns refunds made after an earlier payout, to be recovered.
 */
export async function settlementCandidates(providerId: string, opts: { periodEnd?: string; now?: Date } = {}, session?: ClientSession) {
  await connectDB();
  const now = opts.now ?? new Date();
  const { settlementHoldDays } = await getSettings(session);
  const holdCutoff = new Date(now.getTime() - settlementHoldDays * DAY);
  const requested = opts.periodEnd ? endOfLagosDay(opts.periodEnd) : now;
  const cutoff = requested < holdCutoff ? requested : holdCutoff;
  const provider = new Types.ObjectId(providerId);

  const base = { provider, processedAt: { $ne: null }, status: { $in: SETTLEABLE_STATUSES }, settlement: null, storageAmountKobo: { $gt: 0 } };
  const all = (await Payment.find({ ...base, paidAt: { $lte: requested } })
    .select("reference booking purpose paidAt storageAmountKobo commissionBps commissionKobo providerEarningKobo refunds requiresManualReview")
    .sort({ paidAt: 1 })
    .session(session ?? null)
    .lean()) as (PaymentRow & { requiresManualReview?: boolean })[];
  const disputed = new Set(
    (await Dispute.find({ booking: { $in: [...new Set(all.map((p) => p.booking.toString()))] }, status: { $in: OPEN_DISPUTES } }).select("booking").session(session ?? null).lean()).map((d) => d.booking.toString()),
  );

  const held = { holdPeriod: 0, refundPending: 0, review: 0, dispute: 0 };
  const payments: (PaymentRow & ReturnType<typeof paymentLine>)[] = [];
  for (const p of all) {
    if (p.paidAt > cutoff) held.holdPeriod++;
    else if (p.refunds.some((r) => r.status === "pending")) held.refundPending++;
    else if (p.requiresManualReview) held.review++;
    else if (disputed.has(p.booking.toString())) held.dispute++;
    else payments.push({ ...p, ...paymentLine(p) });
  }

  // Storage refunds processed after the payment was already paid out to the provider.
  const paidOut = await Settlement.find({ provider, status: "paid" }).select("_id").session(session ?? null).lean();
  const adjustments: { payment: Types.ObjectId; paymentReference: string; refundId: Types.ObjectId; amountKobo: number }[] = [];
  if (paidOut.length) {
    const settled = (await Payment.find({ provider, settlement: { $in: paidOut.map((s) => s._id) }, refunds: { $elemMatch: { status: "processed", clawbackSettlement: null } } })
      .select("reference commissionBps storageAmountKobo refunds")
      .session(session ?? null)
      .lean()) as PaymentRow[];
    for (const p of settled) {
      for (const r of p.refunds) {
        if (r.status !== "processed" || r.clawbackSettlement || (r.portion ?? "storage") !== "storage") continue;
        const share = providerShareOfRefund(r.amountKobo, p.commissionBps);
        if (share > 0) adjustments.push({ payment: p._id, paymentReference: p.reference, refundId: r._id, amountKobo: share });
      }
    }
  }

  const totals = payments.reduce(
    (t, p) => ({ grossKobo: t.grossKobo + p.grossKobo, refundsKobo: t.refundsKobo + p.refundKobo, commissionKobo: t.commissionKobo + p.commissionKobo, netKobo: t.netKobo + p.netKobo }),
    { grossKobo: 0, refundsKobo: 0, commissionKobo: 0, netKobo: 0 },
  );
  const clawbackKobo = adjustments.reduce((s, a) => s + a.amountKobo, 0);
  return { cutoff, settlementHoldDays, payments, adjustments, held, totals: { ...totals, clawbackKobo, payoutKobo: totals.netKobo - clawbackKobo } };
}

/** Admin overview: providers with money waiting to be settled (before the hold period and exclusions). */
export async function providersWithUnsettledEarnings() {
  await connectDB();
  const rows = await Payment.aggregate<{ _id: Types.ObjectId; earning: number; count: number; oldest: Date }>([
    { $match: { processedAt: { $ne: null }, status: { $in: SETTLEABLE_STATUSES }, settlement: null, storageAmountKobo: { $gt: 0 } } },
    { $group: { _id: "$provider", earning: { $sum: "$providerEarningKobo" }, count: { $sum: 1 }, oldest: { $min: "$paidAt" } } },
    { $sort: { oldest: 1 } },
    { $limit: 100 },
  ]);
  const profiles = await ProviderProfile.find({ _id: { $in: rows.map((r) => r._id) } }).select("displayName status").lean();
  const byId = new Map(profiles.map((p) => [p._id.toString(), p]));
  return rows.map((r) => ({ providerId: r._id.toString(), displayName: byId.get(r._id.toString())?.displayName ?? "Unknown", status: byId.get(r._id.toString())?.status, earningKobo: r.earning, count: r.count, oldest: r.oldest }));
}

/**
 * Admin: draft a settlement for a provider from the eligible payments. The
 * payments are claimed inside the transaction (only while unsettled and with
 * no refund in flight), so two drafts can never include the same payment.
 */
export async function createSettlement(admin: SessionUser, input: { providerId: string; periodEnd?: string; notes?: string }) {
  const result = await withTransaction(async (session) => {
    const profile = await ProviderProfile.findById(input.providerId).select("+bank displayName user").session(session).lean();
    if (!profile) throw notFound("Provider not found");
    if (!profile.bank) throw badRequest("This provider hasn't added bank details yet, so there's nowhere to pay them");
    const c = await settlementCandidates(input.providerId, { periodEnd: input.periodEnd }, session);
    if (c.payments.length === 0 && c.adjustments.length === 0) throw badRequest("Nothing is ready to settle for this provider yet");
    if (c.totals.payoutKobo <= 0) {
      throw badRequest(`Refunds to recover (${formatNaira(c.totals.clawbackKobo)}) are more than the earnings ready (${formatNaira(c.totals.netKobo)}). Wait for more earnings before settling.`);
    }
    const ref = reference("ST");
    const [st] = await Settlement.create(
      [
        {
          reference: ref,
          provider: profile._id,
          payments: c.payments.map((p) => p._id),
          periodStart: c.payments[0]?.paidAt ?? c.cutoff,
          periodEnd: c.cutoff,
          grossKobo: c.totals.grossKobo,
          refundsKobo: c.totals.refundsKobo,
          commissionKobo: c.totals.commissionKobo,
          clawbackKobo: c.totals.clawbackKobo,
          payoutKobo: c.totals.payoutKobo,
          adjustments: c.adjustments.map((a) => ({ payment: a.payment, refundId: a.refundId, amountKobo: a.amountKobo })),
          status: "pending",
          createdBy: admin.id,
          notes: input.notes,
        },
      ],
      { session },
    );
    const claimed = await Payment.updateMany(
      { _id: { $in: c.payments.map((p) => p._id) }, settlement: null, "refunds.status": { $ne: "pending" } },
      { $set: { settlement: st!._id } },
      { session },
    );
    if (claimed.modifiedCount !== c.payments.length) throw conflict("Some of these payments changed while the settlement was being prepared. Try again.");
    for (const a of c.adjustments) {
      const r = await Payment.updateOne(
        { _id: a.payment },
        { $set: { "refunds.$[r].clawbackSettlement": st!._id } },
        { session, arrayFilters: [{ "r._id": a.refundId, "r.clawbackSettlement": null }] },
      );
      if (r.modifiedCount !== 1) throw conflict("A refund changed while the settlement was being prepared. Try again.");
    }
    await audit({ id: admin.id, role: "admin" }, "settlement.create", { type: "Settlement", id: st!._id }, `${ref} for ${profile.displayName}: ${formatNaira(c.totals.payoutKobo)}`, { payments: c.payments.length, adjustments: c.adjustments.length }, session);
    return { id: st!._id.toString(), reference: ref, payoutKobo: c.totals.payoutKobo };
  });
  return result;
}

export async function approveSettlement(admin: SessionUser, settlementId: string) {
  await connectDB();
  const st = await Settlement.findOneAndUpdate({ _id: settlementId, status: "pending" }, { $set: { status: "approved", approvedBy: admin.id, approvedAt: new Date() } }, { returnDocument: "after" });
  if (!st) throw (await Settlement.exists({ _id: settlementId })) ? conflict("Only pending settlements can be approved") : notFound("Settlement not found");
  await audit({ id: admin.id, role: "admin" }, "settlement.approve", { type: "Settlement", id: st._id }, `${st.reference}: ${formatNaira(st.payoutKobo)}`);
  return st;
}

/** Record that the bank transfer went out. The provider is told; payment is made outside STORESPACE. */
export async function markSettlementPaid(admin: SessionUser, settlementId: string, input: { payoutReference: string }) {
  await connectDB();
  const st = await Settlement.findOneAndUpdate(
    { _id: settlementId, status: "approved" },
    { $set: { status: "paid", paidBy: admin.id, paidAt: new Date(), payoutReference: input.payoutReference } },
    { returnDocument: "after" },
  );
  if (!st) throw (await Settlement.exists({ _id: settlementId })) ? conflict("Only approved settlements can be marked as paid") : notFound("Settlement not found");
  await audit({ id: admin.id, role: "admin" }, "settlement.paid", { type: "Settlement", id: st._id }, `${st.reference}: ${formatNaira(st.payoutKobo)} ref ${input.payoutReference}`);
  const profile = await ProviderProfile.findById(st.provider).select("user").lean();
  if (profile) {
    await notify({
      userId: profile.user.toString(),
      type: "settlement.paid",
      title: "Payout sent",
      body: `We've sent ${formatNaira(st.payoutKobo)} to your bank account (settlement ${st.reference}, transfer reference ${input.payoutReference}). Banks can take up to a working day.`,
      link: "/provider/earnings",
    });
  }
  return st;
}

/** Reject a draft or approved settlement. Its payments and recovered refunds go back to the pool. */
export async function rejectSettlement(admin: SessionUser, settlementId: string, reason: string) {
  return withTransaction(async (session) => {
    const st = await Settlement.findOneAndUpdate(
      { _id: settlementId, status: { $in: ["pending", "approved"] } },
      { $set: { status: "rejected", rejectedBy: admin.id, rejectedAt: new Date(), rejectionReason: reason } },
      { session, returnDocument: "after" },
    );
    if (!st) throw (await Settlement.exists({ _id: settlementId }).session(session)) ? conflict("Only pending or approved settlements can be rejected") : notFound("Settlement not found");
    await Payment.updateMany({ settlement: st._id }, { $set: { settlement: null } }, { session });
    await Payment.updateMany({ "refunds.clawbackSettlement": st._id }, { $set: { "refunds.$[r].clawbackSettlement": null } }, { session, arrayFilters: [{ "r.clawbackSettlement": st._id }] });
    await audit({ id: admin.id, role: "admin" }, "settlement.reject", { type: "Settlement", id: st._id }, `${st.reference}: ${reason}`, undefined, session);
    return st;
  });
}

// ---------------------------------------------------------------- Queries

export async function listSettlementsForAdmin(filter: { status?: string; providerId?: string }, page = 1, pageSize = 25) {
  await connectDB();
  const q: Record<string, unknown> = {};
  if (filter.status) q.status = filter.status;
  if (filter.providerId) q.provider = filter.providerId;
  const [items, total, counts] = await Promise.all([
    Settlement.find(q).select("-payments -adjustments").populate("provider", "displayName").sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Settlement.countDocuments(q),
    Settlement.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
  ]);
  return { items, total, pageSize, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) as Record<string, number> };
}

/**
 * Admin settlement detail. The full bank account number is only shown once
 * the settlement is approved (when someone needs it to make the transfer),
 * and each such view is audited.
 */
export async function getSettlementForAdmin(admin: SessionUser, settlementId: string) {
  await connectDB();
  const st = await Settlement.findById(settlementId).populate("createdBy approvedBy paidBy rejectedBy transfers.initiatedBy", "name").lean();
  if (!st) return null;
  const [payments, adjustments, profile] = await Promise.all([
    Payment.find({ _id: { $in: st.payments } }).select("reference purpose cycleNumber paidAt storageAmountKobo commissionBps commissionKobo providerEarningKobo refunds booking").populate("booking", "reference").sort({ paidAt: 1 }).lean(),
    Payment.find({ _id: { $in: st.adjustments.map((a: { payment: Types.ObjectId }) => a.payment) } }).select("reference").lean(),
    ProviderProfile.findById(st.provider).select("+bank displayName status user").lean(),
  ]);
  let bank: { bankName: string; accountName: string; accountNumber: string } | null = null;
  if (profile?.bank) {
    const showFull = st.status === "approved" || st.status === "sending";
    bank = {
      bankName: profile.bank.bankName,
      accountName: profile.bank.accountName,
      accountNumber: showFull ? decrypt(profile.bank.accountNumberEncrypted) : `••••••${profile.bank.accountNumberLast4}`,
    };
    if (showFull) await audit({ id: admin.id, role: "admin" }, "settlement.view_bank", { type: "Settlement", id: st._id }, st.reference);
  }
  const refs = new Map(adjustments.map((p) => [p._id.toString(), p.reference]));
  return {
    settlement: st,
    provider: profile ? { id: profile._id.toString(), displayName: profile.displayName, status: profile.status } : null,
    bank,
    lines: payments.map((p) => ({ ...p, ...paymentLine(p as unknown as PaymentRow) })),
    adjustments: st.adjustments.map((a: { payment: Types.ObjectId; amountKobo: number }) => ({ paymentReference: refs.get(a.payment.toString()) ?? "", amountKobo: a.amountKobo })),
  };
}

/** What a provider sees: their settlements, never another provider's, and never the bank number in full. */
export async function listProviderSettlements(providerId: string, limit = 50) {
  await connectDB();
  return Settlement.find({ provider: providerId, status: { $ne: "rejected" } })
    .select("reference periodStart periodEnd grossKobo refundsKobo commissionKobo clawbackKobo payoutKobo status paidAt payoutReference createdAt")
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
}

/** Settlement counts for the admin dashboard. */
export async function settlementsAwaitingAction() {
  await connectDB();
  const [pending, approved, sending] = await Promise.all([Settlement.countDocuments({ status: "pending" }), Settlement.countDocuments({ status: "approved" }), Settlement.countDocuments({ status: "sending" })]);
  return { pending, approved, sending };
}


/**
 * Provider earnings, net of storage refunds: not yet in a payout, in a payout
 * being prepared, and paid out (what was actually transferred).
 */
export async function providerEarningsSummary(providerId: string) {
  await connectDB();
  const provider = new Types.ObjectId(providerId);
  const [open, paid, recent] = await Promise.all([
    Payment.find({ provider, processedAt: { $ne: null }, status: { $in: SETTLEABLE_STATUSES }, storageAmountKobo: { $gt: 0 }, settlement: { $ne: null } })
      .select("settlement storageAmountKobo commissionBps commissionKobo providerEarningKobo refunds")
      .populate("settlement", "status")
      .lean(),
    Settlement.aggregate<{ _id: null; payout: number; count: number }>([{ $match: { provider, status: "paid" } }, { $group: { _id: null, payout: { $sum: "$payoutKobo" }, count: { $sum: 1 } } }]),
    Payment.find({ provider, processedAt: { $ne: null }, storageAmountKobo: { $gt: 0 } })
      .select("reference purpose cycleNumber storageAmountKobo commissionBps commissionKobo providerEarningKobo refundedKobo refunds status paidAt settlement booking")
      .populate("booking", "reference")
      .populate("settlement", "status reference")
      .sort({ paidAt: -1 })
      .limit(50)
      .lean(),
  ]);
  const unsettledRows = (await Payment.find({ provider, processedAt: { $ne: null }, status: { $in: SETTLEABLE_STATUSES }, storageAmountKobo: { $gt: 0 }, settlement: null })
    .select("storageAmountKobo commissionBps commissionKobo providerEarningKobo refunds")
    .limit(5_000)
    .lean()) as unknown as PaymentRow[];
  const sum = (rows: PaymentRow[]) => rows.reduce((t, p) => {
    const l = paymentLine(p);
    return { net: t.net + l.netKobo, commission: t.commission + l.commissionKobo, refunded: t.refunded + l.refundKobo, count: t.count + 1 };
  }, { net: 0, commission: 0, refunded: 0, count: 0 });
  const processing = (open as unknown as (PaymentRow & { settlement: { status: string } | null })[]).filter((p) => p.settlement && ["pending", "approved", "sending"].includes(p.settlement.status));
  return {
    unsettled: sum(unsettledRows),
    processing: sum(processing),
    paidOut: { payout: paid[0]?.payout ?? 0, count: paid[0]?.count ?? 0 },
    recent: recent.map((p) => ({ ...p, net: paymentLine(p as unknown as PaymentRow).netKobo })),
  };
}
