import "server-only";
import { connectDB } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { AppError, badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { formatNaira } from "@/lib/money";
import {
  PaystackError,
  createTransferRecipient,
  finalizeTransfer,
  initiateTransfer,
  resendTransferOtp,
  transfersEnabled,
  verifyTransfer,
  type PaystackTransfer,
} from "@/lib/paystack";
import { audit, type AuditActor } from "@/modules/admin/audit";
import { getSettings } from "@/modules/admin/settings";
import type { SessionUser } from "@/modules/auth/session";
import { notify, notifyAdmins } from "@/modules/notification/service";
import { Payment } from "@/modules/payment/model";
import { ProviderProfile } from "@/modules/provider/model";
import { Settlement, TRANSFER_STATUSES, type TransferStatus } from "./model";

/**
 * Provider payouts through Paystack Transfers.
 *
 * approved --send--> sending --(Paystack: success)--> paid
 *                       \--(failed / reversed / never created)--> approved (send again, or reject)
 *
 * Paystack is the source of truth: webhooks only prompt us to ask Paystack for
 * the transfer's status (GET /transfer/verify), and nothing is marked paid on
 * the strength of a request or a webhook body alone. Each attempt has its own
 * reference, so a repeated call can't send money twice, and a new attempt is
 * only possible once the previous one has definitely failed.
 */

const IN_FLIGHT: TransferStatus[] = ["initiating", "otp", "pending", "received"];
const FAILED: TransferStatus[] = ["failed", "reversed", "abandoned", "blocked", "rejected", "not_found"];
/** An attempt Paystack has no record of after this long was never created. */
const NOT_FOUND_AFTER_MS = 10 * 60 * 1000;

const SYSTEM: AuditActor = { role: "system" };

type Attempt = {
  reference: string;
  transferCode?: string | null;
  status: TransferStatus;
  amountKobo: number;
  accountLast4?: string | null;
  message?: string | null;
  initiatedBy: { toString(): string };
  initiatedAt: Date;
  updatedAt: Date;
  completedAt?: Date | null;
};

function toStatus(raw: string | undefined): TransferStatus {
  const s = (raw ?? "").toLowerCase();
  return (TRANSFER_STATUSES as readonly string[]).includes(s) && s !== "initiating" && s !== "not_found" ? (s as TransferStatus) : "pending";
}

/** Paystack transfer references: lowercase letters, digits, - and _ only, at least 16 characters. */
export function transferReference(settlementReference: string, attempt: number) {
  return `storespace_${settlementReference.toLowerCase().replace(/[^a-z0-9_-]/g, "")}_t${attempt}`;
}

// ---------------------------------------------------------------- Readiness

export type PayoutReadiness = { enabled: boolean; canSend: boolean; reasons: string[] };

/**
 * Whether this admin can send this settlement through Paystack now, and if not, why.
 * The same checks run again inside sendSettlementPayout; this is for the page.
 */
export async function payoutReadiness(admin: SessionUser, settlementId: string): Promise<PayoutReadiness> {
  await connectDB();
  if (!transfersEnabled()) return { enabled: false, canSend: false, reasons: ["Automatic payouts are off. Set PAYSTACK_TRANSFERS_ENABLED=true to send through Paystack."] };
  const st = await Settlement.findById(settlementId).select("status provider createdBy approvedAt").lean();
  if (!st) return { enabled: true, canSend: false, reasons: ["Settlement not found"] };
  return { enabled: true, ...(await blockers(admin, st)) };
}

async function blockers(admin: SessionUser, st: { _id: unknown; status: string; provider: unknown; createdBy: unknown; approvedAt?: Date | null }) {
  const reasons: string[] = [];
  if (st.status !== "approved") reasons.push("Only approved settlements can be sent.");
  const profile = await ProviderProfile.findById(st.provider).select("+bank status").lean();
  const bank = profile?.bank;
  if (!bank) reasons.push("The provider has no bank details on file.");
  else {
    if (!bank.bankCode || !bank.verified) reasons.push("The provider's bank account hasn't been confirmed with Paystack. Ask them to choose their bank from the list and save their details again.");
    if (st.approvedAt && bank.updatedAt && bank.updatedAt > st.approvedAt) {
      reasons.push("The provider changed their bank details after this settlement was approved. Check the change with them, then reject this settlement and draft a new one.");
    }
  }
  if (profile?.status === "suspended") reasons.push("The provider is suspended.");
  if (st.approvedAt && (await Payment.exists({ settlement: st._id, "refunds.createdAt": { $gt: st.approvedAt } }))) {
    reasons.push("A refund was made on one of these payments after approval. Reject this settlement and draft a new one so the amount is right.");
  }
  const settings = await getSettings();
  if (settings.payoutsRequireSecondAdmin && String(st.createdBy) === admin.id) reasons.push("Two-person rule: an administrator other than the one who drafted this settlement has to send it.");
  return { canSend: reasons.length === 0, reasons };
}

// ---------------------------------------------------------------- Send

export type PayoutOutcome = { status: "paid" | "sending" | "approved"; transferStatus: TransferStatus; message?: string };

/** Admin: send an approved settlement to the provider's bank through Paystack. */
export async function sendSettlementPayout(admin: SessionUser, settlementId: string): Promise<PayoutOutcome> {
  await connectDB();
  if (!transfersEnabled()) throw conflict("Automatic payouts are off on this server");
  const st = await Settlement.findById(settlementId).lean();
  if (!st) throw notFound("Settlement not found");
  if (st.status !== "approved") throw conflict(st.status === "sending" ? "This payout is already on its way" : "Only approved settlements can be sent");
  const check = await blockers(admin, st);
  if (!check.canSend) {
    const twoPerson = check.reasons.find((r) => r.startsWith("Two-person rule"));
    if (twoPerson && check.reasons.length === 1) throw forbidden(twoPerson);
    throw conflict(check.reasons.join(" "));
  }

  // The recipient is registered before anything is claimed: if Paystack refuses the account, nothing changes.
  const profile = (await ProviderProfile.findById(st.provider).select("+bank displayName").lean())!;
  const bank = profile.bank!;
  let recipientCode = bank.recipientCode ?? undefined;
  if (!recipientCode) {
    try {
      ({ recipientCode } = await createTransferRecipient({ name: bank.accountName, accountNumber: decrypt(bank.accountNumberEncrypted), bankCode: bank.bankCode!, metadata: { providerId: profile._id.toString() } }));
    } catch (err) {
      throw err instanceof PaystackError ? new AppError("PAYMENT_ERROR", `Paystack couldn't set up this bank account for payouts: ${err.message.replace(/^Payment provider: /, "")}`) : err;
    }
    // Saved only if the bank details are still the ones we registered.
    await ProviderProfile.updateOne({ _id: profile._id, "bank.accountNumberEncrypted": bank.accountNumberEncrypted, "bank.bankCode": bank.bankCode }, { $set: { "bank.recipientCode": recipientCode } });
  }

  // Claim: only one admin, once, can move it from approved to sending.
  const reference = transferReference(st.reference, (st.transfers?.length ?? 0) + 1);
  const now = new Date();
  const claimed = await Settlement.findOneAndUpdate(
    { _id: st._id, status: "approved", updatedAt: st.updatedAt },
    {
      $set: { status: "sending" },
      $push: { transfers: { reference, status: "initiating", amountKobo: st.payoutKobo, accountLast4: bank.accountNumberLast4, initiatedBy: admin.id, initiatedAt: now, updatedAt: now } },
    },
    { returnDocument: "after" },
  );
  if (!claimed) throw conflict("This settlement changed while you were sending it. Reload and check before trying again.");
  await audit({ id: admin.id, role: "admin" }, "settlement.payout_sent", { type: "Settlement", id: st._id }, `${st.reference}: ${formatNaira(st.payoutKobo)} via Paystack (${reference})`, { reference, accountLast4: bank.accountNumberLast4 });

  let tx: PaystackTransfer;
  try {
    tx = await initiateTransfer({ amountKobo: st.payoutKobo, recipientCode: recipientCode!, reference, reason: `STORESPACE payout ${st.reference}` });
  } catch (err) {
    const definite = err instanceof PaystackError && err.httpStatus !== undefined && err.httpStatus >= 400 && err.httpStatus < 500;
    if (definite) {
      // Paystack refused the request (e.g. balance too low), so no transfer exists.
      const msg = err.message.replace(/^Payment provider: /, "");
      await failAttempt(st._id.toString(), reference, "failed", msg, { id: admin.id, role: "admin" });
      throw new AppError("PAYMENT_ERROR", `Paystack didn't send the payout: ${msg}`);
    }
    // Timeout or server error: the transfer may or may not exist. Leave it in flight and check with Paystack.
    await Settlement.updateOne({ _id: st._id, "transfers.reference": reference }, { $set: { "transfers.$.message": "Waiting for Paystack to confirm", "transfers.$.updatedAt": new Date() } });
    return { status: "sending", transferStatus: "initiating", message: "Paystack didn't answer in time. We'll check the transfer with Paystack before doing anything else; don't send it another way meanwhile." };
  }
  return applyTransfer(reference, tx, { id: admin.id, role: "admin" });
}

/** Admin: finish a transfer that's waiting for Paystack's OTP. */
export async function finalizePayoutOtp(admin: SessionUser, settlementId: string, otp: string): Promise<PayoutOutcome> {
  const { st, attempt } = await inFlight(settlementId);
  if (attempt.status !== "otp" || !attempt.transferCode) throw conflict("This payout isn't waiting for an OTP");
  const settings = await getSettings();
  if (settings.payoutsRequireSecondAdmin && String(st.createdBy) === admin.id) throw forbidden("Two-person rule: an administrator other than the one who drafted this settlement has to complete it.");
  let tx: PaystackTransfer;
  try {
    tx = await finalizeTransfer(attempt.transferCode, otp);
  } catch (err) {
    if (err instanceof PaystackError && err.httpStatus !== undefined && err.httpStatus >= 400 && err.httpStatus < 500) throw badRequest(err.message.replace(/^Payment provider: /, ""));
    throw err;
  }
  await audit({ id: admin.id, role: "admin" }, "settlement.payout_otp", { type: "Settlement", id: st._id }, `${st.reference}: OTP entered (${attempt.reference})`);
  // finalize may answer before the transfer settles; fill in what it returns, then rely on verify.
  return applyTransfer(attempt.reference, { ...tx, reference: tx.reference ?? attempt.reference, amount: tx.amount ?? attempt.amountKobo, currency: tx.currency ?? "NGN" }, { id: admin.id, role: "admin" });
}

export async function resendPayoutOtp(admin: SessionUser, settlementId: string) {
  const { st, attempt } = await inFlight(settlementId);
  if (attempt.status !== "otp" || !attempt.transferCode) throw conflict("This payout isn't waiting for an OTP");
  await resendTransferOtp(attempt.transferCode);
  await audit({ id: admin.id, role: "admin" }, "settlement.payout_otp_resent", { type: "Settlement", id: st._id }, st.reference);
}

async function inFlight(settlementId: string) {
  await connectDB();
  const st = await Settlement.findById(settlementId).lean();
  if (!st) throw notFound("Settlement not found");
  const attempt = st.transfers?.at(-1) as Attempt | undefined;
  if (st.status !== "sending" || !attempt || !IN_FLIGHT.includes(attempt.status)) throw conflict("No payout is in progress for this settlement");
  return { st, attempt };
}

// ---------------------------------------------------------------- Status from Paystack

/**
 * Apply a transfer as Paystack reports it. Idempotent: every write is
 * conditional on the state it moves from, so repeated webhooks, a webhook
 * racing a status check, or a retried request change nothing twice.
 */
export async function applyTransfer(reference: string, tx: PaystackTransfer, actor: AuditActor): Promise<PayoutOutcome> {
  await connectDB();
  const st = await Settlement.findOne({ "transfers.reference": reference }).lean();
  if (!st) throw notFound("No settlement has this transfer reference");
  const attempt = (st.transfers as Attempt[]).find((t) => t.reference === reference) as Attempt;
  const status = toStatus(tx.status);
  const now = new Date();

  if (tx.amount !== attempt.amountKobo || (tx.currency && tx.currency !== "NGN")) {
    // Never mark paid on a mismatch; a person has to look.
    const msg = `Paystack reports ${tx.currency ?? "NGN"} ${tx.amount} kobo, expected ${attempt.amountKobo}`;
    await Settlement.updateOne({ _id: st._id, "transfers.reference": reference }, { $set: { "transfers.$.message": msg.slice(0, 300), "transfers.$.updatedAt": now } });
    await audit(actor, "settlement.payout_mismatch", { type: "Settlement", id: st._id }, `${st.reference}: ${msg}`);
    await notifyAdmins({ type: "settlement.payout_mismatch", title: `Payout ${st.reference} needs checking`, body: `${msg}. It hasn't been marked as paid.`, link: `/admin/settlements/${st._id}` });
    return { status: st.status as PayoutOutcome["status"], transferStatus: attempt.status, message: msg };
  }

  if (status === "success") {
    const res = await Settlement.updateOne(
      { _id: st._id, status: "sending", transfers: { $elemMatch: { reference, status: { $in: IN_FLIGHT } } } },
      {
        $set: {
          status: "paid",
          paidAt: tx.transferred_at ? new Date(tx.transferred_at) : now,
          paidBy: attempt.initiatedBy,
          payoutReference: reference,
          "transfers.$.status": "success",
          "transfers.$.transferCode": tx.transfer_code ?? attempt.transferCode,
          "transfers.$.message": null,
          "transfers.$.updatedAt": now,
          "transfers.$.completedAt": now,
        },
      },
    );
    if (res.modifiedCount === 1) {
      await audit(actor, "settlement.paid", { type: "Settlement", id: st._id }, `${st.reference}: ${formatNaira(st.payoutKobo)} via Paystack ${reference}`, { via: "paystack" });
      const profile = await ProviderProfile.findById(st.provider).select("user").lean();
      if (profile) {
        await notify({
          userId: profile.user.toString(),
          type: "settlement.paid",
          title: "Payout sent",
          body: `We've sent ${formatNaira(st.payoutKobo)} to your bank account ending ${attempt.accountLast4 ?? "on file"} (settlement ${st.reference}). Banks can take up to a working day.`,
          link: "/provider/earnings",
        });
      }
    }
    const after = await Settlement.findById(st._id).select("status").lean();
    return { status: after!.status as PayoutOutcome["status"], transferStatus: "success" };
  }

  if (FAILED.includes(status)) {
    const msg = tx.gateway_response || tx.reason || `Paystack marked the transfer ${status}`;
    if (status === "reversed" && st.status === "paid" && st.payoutReference === reference) {
      // Paid, then the bank sent it back: the provider hasn't got the money after all.
      const res = await Settlement.updateOne(
        { _id: st._id, status: "paid", payoutReference: reference, transfers: { $elemMatch: { reference, status: "success" } } },
        { $set: { status: "approved", "transfers.$.status": "reversed", "transfers.$.message": msg.slice(0, 300), "transfers.$.updatedAt": now }, $unset: { paidAt: 1, paidBy: 1, payoutReference: 1 } },
      );
      if (res.modifiedCount === 1) {
        await audit(actor, "settlement.payout_reversed", { type: "Settlement", id: st._id }, `${st.reference}: ${msg}`);
        await notifyAdmins({ type: "settlement.payout_reversed", title: `Payout ${st.reference} was reversed`, body: `${formatNaira(st.payoutKobo)} came back from the provider's bank: ${msg}. It's back to approved; check the bank details, then send it again or reject it.`, link: `/admin/settlements/${st._id}` });
        const profile = await ProviderProfile.findById(st.provider).select("user").lean();
        if (profile) {
          await notify({ userId: profile.user.toString(), type: "settlement.reversed", title: "Your payout was returned by the bank", body: `The ${formatNaira(st.payoutKobo)} payout for settlement ${st.reference} came back. Please check your bank details; we'll send it again.`, link: "/provider/earnings" });
        }
      }
      return { status: "approved", transferStatus: "reversed", message: msg };
    }
    await failAttempt(st._id.toString(), reference, status, msg, actor);
    const after = await Settlement.findById(st._id).select("status").lean();
    return { status: after!.status as PayoutOutcome["status"], transferStatus: status, message: msg };
  }

  // Still in flight (otp, pending, received): record what Paystack says.
  await Settlement.updateOne(
    { _id: st._id, status: "sending", transfers: { $elemMatch: { reference, status: { $in: IN_FLIGHT } } } },
    { $set: { "transfers.$.status": status, "transfers.$.transferCode": tx.transfer_code ?? attempt.transferCode, "transfers.$.message": status === "otp" ? "Enter the OTP Paystack sent to finish the transfer" : null, "transfers.$.updatedAt": now } },
  );
  return { status: "sending", transferStatus: status, message: status === "otp" ? "Paystack sent an OTP to the business owner. Enter it to finish the transfer." : undefined };
}

/** An in-flight attempt definitely failed: record why and put the settlement back to approved. */
async function failAttempt(settlementId: string, reference: string, status: TransferStatus, message: string, actor: AuditActor) {
  const now = new Date();
  const res = await Settlement.updateOne(
    { _id: settlementId, status: "sending", transfers: { $elemMatch: { reference, status: { $in: IN_FLIGHT } } } },
    { $set: { status: "approved", "transfers.$.status": status, "transfers.$.message": message.slice(0, 300), "transfers.$.updatedAt": now, "transfers.$.completedAt": now } },
  );
  if (res.modifiedCount === 1) {
    const st = (await Settlement.findById(settlementId).select("reference payoutKobo").lean())!;
    await audit(actor, "settlement.payout_failed", { type: "Settlement", id: settlementId }, `${st.reference}: ${message}`.slice(0, 500), { reference, status });
    await notifyAdmins({ type: "settlement.payout_failed", title: `Payout ${st.reference} didn't go through`, body: `${formatNaira(st.payoutKobo)}: ${message}. It's back to approved; fix the cause, then send it again or reject it.`, link: `/admin/settlements/${settlementId}` });
  }
}

/**
 * Ask Paystack for the latest attempt's status and apply it. Also catches a
 * reversal of a recent payout. Used by the "Check status" button, webhooks
 * and the daily job.
 */
export async function syncSettlementPayout(settlementId: string, actor: AuditActor = SYSTEM): Promise<PayoutOutcome | null> {
  await connectDB();
  const st = await Settlement.findById(settlementId).select("status transfers payoutReference").lean();
  const attempt = st?.transfers?.at(-1) as Attempt | undefined;
  if (!st || !attempt) return null;
  const check = (st.status === "sending" && IN_FLIGHT.includes(attempt.status)) || (st.status === "paid" && attempt.status === "success" && st.payoutReference === attempt.reference);
  if (!check) return null;
  const tx = await verifyTransfer(attempt.reference);
  if (!tx) {
    if (st.status === "sending" && Date.now() - attempt.initiatedAt.getTime() > NOT_FOUND_AFTER_MS) {
      await failAttempt(settlementId, attempt.reference, "not_found", "Paystack has no record of this transfer, so it was never sent", actor);
      return { status: "approved", transferStatus: "not_found" };
    }
    return { status: st.status as PayoutOutcome["status"], transferStatus: attempt.status };
  }
  return applyTransfer(attempt.reference, tx, actor);
}

/** Webhook entry point: any transfer.* event just prompts a status check with Paystack. */
export async function syncTransferByReference(reference: string) {
  await connectDB();
  const st = await Settlement.findOne({ "transfers.reference": reference }).select("_id").lean();
  if (!st) return { ignored: true as const };
  return { result: await syncSettlementPayout(st._id.toString()) };
}

/** Daily job: payouts still in flight, and payouts made in the last 3 days (to catch reversals). */
export async function syncOpenPayouts(now = new Date()) {
  await connectDB();
  const since = new Date(now.getTime() - 3 * 86_400_000);
  const open = await Settlement.find({ $or: [{ status: "sending" }, { status: "paid", paidAt: { $gte: since }, "transfers.0": { $exists: true } }] })
    .select("_id")
    .limit(200)
    .lean();
  let checked = 0;
  let failed = 0;
  for (const s of open) {
    try {
      await syncSettlementPayout(s._id.toString());
      checked++;
    } catch (err) {
      failed++;
      console.error("[payouts] sync failed", s._id.toString(), err instanceof Error ? err.message : err);
    }
  }
  return { checked, failed };
}
