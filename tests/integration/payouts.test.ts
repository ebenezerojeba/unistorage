import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import type { Types } from "mongoose";
import { useDb } from "../helpers/db";
import { makeLiveListing, makeUser } from "../helpers/factories";
import { paidBooking } from "../helpers/bookings";
import { decrypt } from "@/lib/crypto";
import { AuditLog } from "@/modules/admin/model";
import { setPayoutsRequireSecondAdmin } from "@/modules/admin/settings";
import type { SessionUser } from "@/modules/auth/session";
import { Notification } from "@/modules/notification/model";
import { Payment } from "@/modules/payment/model";
import { chargeSplit, handlePaystackWebhook, refundPayment } from "@/modules/payment/service";
import { clearBankCache } from "@/modules/provider/banks";
import { ProviderProfile } from "@/modules/provider/model";
import { bankDetailsSchema } from "@/modules/provider/schemas";
import { setBankDetails } from "@/modules/provider/service";
import { Settlement } from "@/modules/settlement/model";
import { finalizePayoutOtp, payoutReadiness, resendPayoutOtp, sendSettlementPayout, syncOpenPayouts, syncSettlementPayout, transferReference } from "@/modules/settlement/payout";
import { approveSettlement, createSettlement, markSettlementPaid, rejectSettlement } from "@/modules/settlement/service";

// ---------------------------------------------------------------- Paystack stand-in
// The transfer, recipient and bank endpoints the payout code calls, behind global
// fetch, following the shapes in Paystack's OpenAPI spec. Not a substitute for
// trying a real transfer in Paystack test mode.
type Transfer = { reference: string; transfer_code: string; status: string; amount: number; currency: string; recipient: string; reason?: string; gateway_response?: string | null; transferred_at?: string | null };
const ACCOUNTS: Record<string, string> = { "058:0123456789": "TUNDE STORAGE ENTERPRISES", "044:0987654321": "TUNDE ADEYEMI" };
const gw = {
  transfers: new Map<string, Transfer>(),
  recipients: new Map<string, string>(),
  calls: [] as { method: string; path: string; body?: Record<string, unknown> }[],
  /** What POST /transfer does next. */
  next: "pending" as "pending" | "otp" | "success" | "balance" | "timeout",
  otp: "123456",
  seq: 1,
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ok = (data: unknown, status = 200) => reply(status, { status: true, message: "ok", data });

async function fakeFetch(url: string | URL, init?: RequestInit) {
  const u = new URL(url.toString());
  const method = init?.method ?? "GET";
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
  gw.calls.push({ method, path: u.pathname, body });
  if ((init?.headers as Record<string, string>)?.Authorization !== "Bearer sk_test_dummy") return reply(401, { status: false, message: "Invalid key" });
  if (u.pathname === "/bank") {
    return ok([
      { name: "Guaranty Trust Bank", code: "058", active: true, is_deleted: false, type: "nuban", currency: "NGN", supports_transfer: true },
      { name: "Access Bank", code: "044", active: true, is_deleted: false, type: "nuban", currency: "NGN", supports_transfer: true },
      { name: "Closed Bank", code: "999", active: false, is_deleted: false, type: "nuban", currency: "NGN", supports_transfer: true },
    ]);
  }
  if (u.pathname === "/bank/resolve") {
    const name = ACCOUNTS[`${u.searchParams.get("bank_code")}:${u.searchParams.get("account_number")}`];
    return name ? ok({ account_number: u.searchParams.get("account_number"), account_name: name, bank_id: 9 }) : reply(422, { status: false, message: "Could not resolve account name. Check parameters or try again." });
  }
  if (u.pathname === "/transferrecipient") {
    const key = `${body!.bank_code}:${body!.account_number}`;
    if (!gw.recipients.has(key)) gw.recipients.set(key, `RCP_${gw.seq++}`);
    return ok({ recipient_code: gw.recipients.get(key), type: body!.type }, 201);
  }
  if (u.pathname === "/transfer" && method === "POST") {
    if (gw.next === "timeout") {
      // Paystack received it but the response never arrived.
      gw.transfers.set(String(body!.reference), { reference: String(body!.reference), transfer_code: `TRF_${gw.seq++}`, status: "pending", amount: Number(body!.amount), currency: "NGN", recipient: String(body!.recipient) });
      throw new TypeError("fetch failed");
    }
    if (gw.next === "balance") return reply(400, { status: false, message: "Your balance is not enough to fulfil this request" });
    const t: Transfer = { reference: String(body!.reference), transfer_code: `TRF_${gw.seq++}`, status: gw.next, amount: Number(body!.amount), currency: String(body!.currency), recipient: String(body!.recipient), reason: String(body!.reason) };
    if (t.status === "success") t.transferred_at = new Date().toISOString();
    gw.transfers.set(t.reference, t);
    return ok({ ...t });
  }
  if (u.pathname === "/transfer/finalize_transfer") {
    const t = [...gw.transfers.values()].find((x) => x.transfer_code === body!.transfer_code);
    if (!t || t.status !== "otp") return reply(400, { status: false, message: "Transfer is not currently awaiting OTP" });
    if (body!.otp !== gw.otp) return reply(400, { status: false, message: "Invalid OTP" });
    t.status = "success";
    t.transferred_at = new Date().toISOString();
    return ok({ ...t });
  }
  if (u.pathname === "/transfer/resend_otp") return ok(null);
  if (u.pathname.startsWith("/transfer/verify/")) {
    const t = gw.transfers.get(decodeURIComponent(u.pathname.split("/").pop()!));
    return t ? ok({ ...t }) : reply(404, { status: false, message: "Transfer not found" });
  }
  if (u.pathname === "/refund") return ok({ id: gw.seq++, status: "pending", amount: body!.amount });
  return reply(404, { status: false, message: "Not found" });
}

async function webhook(event: string, data: Record<string, unknown>) {
  const raw = JSON.stringify({ event, data });
  return handlePaystackWebhook(raw, createHmac("sha512", "sk_test_dummy").update(raw).digest("hex"));
}

// ---------------------------------------------------------------- helpers
type Live = Awaited<ReturnType<typeof makeLiveListing>>;
const DAY = 86_400_000;
let seq = 0;

async function payment(booking: { _id: Types.ObjectId; customer: unknown; provider: unknown }, daysAgo = 10) {
  const split = chargeSplit(1_000_000, 0, 1500);
  const paidAt = new Date(Date.now() - daysAgo * DAY);
  return Payment.create({ reference: `PAY-PO${++seq}-${Date.now()}`, booking: booking._id, customer: booking.customer, provider: booking.provider, purpose: "booking", ...split, status: "success", paidAt, processedAt: paidAt });
}

/** A provider with a confirmed bank account and an approved ₦8,500 settlement, drafted by `drafter`. */
async function approvedSettlement(opts: { verified?: boolean } = {}) {
  const live: Live = await makeLiveListing();
  const { session: customer } = await makeUser("customer");
  const { session: admin } = await makeUser("admin");
  if (opts.verified === false) await setBankDetails(live.provider.session, bankDetailsSchema.parse({ bankName: "GTBank", accountName: "Tunde S", accountNumber: "0123456789" }));
  else await setBankDetails(live.provider.session, bankDetailsSchema.parse({ bankCode: "058", accountNumber: "0123456789" }));
  const { booking } = await paidBooking(live, customer);
  const pay = await payment(booking);
  const st = await createSettlement(admin, { providerId: live.provider.profile._id.toString() });
  await approveSettlement(admin, st.id);
  return { live, admin, customer, st, pay };
}

const doc = (id: string) => Settlement.findById(id).lean();
const errCode = (p: Promise<unknown>) => p.then(() => "OK", (e: { code?: string }) => e.code ?? "THROWN");

beforeAll(useDb);
beforeEach(() => {
  gw.transfers.clear();
  gw.recipients.clear();
  gw.calls = [];
  gw.next = "pending";
  clearBankCache();
  process.env.PAYSTACK_TRANSFERS_ENABLED = "true";
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.PAYSTACK_TRANSFERS_ENABLED;
});

describe("payout bank accounts", () => {
  it("takes the account holder's name from the bank, not the form, and flags changes to the owner", async () => {
    const live = await makeLiveListing();
    const saved = await setBankDetails(live.provider.session, bankDetailsSchema.parse({ bankCode: "058", accountNumber: "0123456789", accountName: "Someone Else" }));
    expect(saved).toEqual({ bankName: "Guaranty Trust Bank", accountName: "TUNDE STORAGE ENTERPRISES", accountNumberLast4: "6789", verified: true });
    const raw = (await ProviderProfile.findById(live.provider.profile._id).select("+bank").lean())!.bank!;
    expect(raw).toMatchObject({ bankCode: "058", verified: true });
    expect(decrypt(raw.accountNumberEncrypted)).toBe("0123456789");
    expect(await Notification.countDocuments({ user: live.provider.user._id, type: "provider.bank_changed" })).toBe(0);

    await setBankDetails(live.provider.session, bankDetailsSchema.parse({ bankCode: "044", accountNumber: "0987654321" }));
    expect(await Notification.countDocuments({ user: live.provider.user._id, type: "provider.bank_changed" })).toBe(1);
  });

  it("rejects an account the bank doesn't know, and a bank that isn't on the list", async () => {
    const live = await makeLiveListing();
    await expect(setBankDetails(live.provider.session, bankDetailsSchema.parse({ bankCode: "058", accountNumber: "1111111111" }))).rejects.toMatchObject({ code: "VALIDATION_ERROR", details: [{ path: "accountNumber" }] });
    await expect(setBankDetails(live.provider.session, bankDetailsSchema.parse({ bankCode: "999", accountNumber: "0123456789" }))).rejects.toMatchObject({ code: "VALIDATION_ERROR", details: [{ path: "bankCode" }] });
    // Without a bank code, the name has to be typed (manual payouts only).
    expect(bankDetailsSchema.safeParse({ accountNumber: "0123456789" }).success).toBe(false);
  });
});

describe("sending payouts", () => {
  it("sends once, marks paid only when Paystack confirms, and ignores repeated webhooks", async () => {
    const { admin, st, live } = await approvedSettlement();
    const out = await sendSettlementPayout(admin, st.id);
    expect(out).toMatchObject({ status: "sending", transferStatus: "pending" });

    const ref = transferReference(st.reference, 1);
    expect(ref).toMatch(/^[a-z0-9_-]{16,50}$/);
    const sent = gw.calls.find((c) => c.path === "/transfer")!.body!;
    expect(sent).toMatchObject({ source: "balance", amount: 850_000, currency: "NGN", reference: ref, recipient: "RCP_1" });
    const rcp = gw.calls.find((c) => c.path === "/transferrecipient")!.body!;
    expect(rcp).toMatchObject({ type: "nuban", account_number: "0123456789", bank_code: "058", name: "TUNDE STORAGE ENTERPRISES", currency: "NGN" });
    expect((await ProviderProfile.findById(live.provider.profile._id).select("+bank").lean())!.bank!.recipientCode).toBe("RCP_1");

    // Can't be sent again, paid by hand, or rejected while in flight.
    expect(await errCode(sendSettlementPayout(admin, st.id))).toBe("CONFLICT");
    expect(await errCode(markSettlementPaid(admin, st.id, { payoutReference: "TRF-HAND" }))).toBe("CONFLICT");
    expect(await errCode(rejectSettlement(admin, st.id, "changed my mind"))).toBe("CONFLICT");
    expect(gw.calls.filter((c) => c.path === "/transfer")).toHaveLength(1);

    // A webhook body claiming success isn't enough: Paystack still says pending.
    await webhook("transfer.success", { reference: ref, status: "success", amount: 850_000 });
    expect((await doc(st.id))!.status).toBe("sending");

    gw.transfers.get(ref)!.status = "success";
    gw.transfers.get(ref)!.transferred_at = new Date().toISOString();
    await webhook("transfer.success", { reference: ref, status: "success", amount: 850_000, id: 77 });
    const paid = (await doc(st.id))!;
    expect(paid).toMatchObject({ status: "paid", payoutReference: ref });
    expect(paid.transfers[0]).toMatchObject({ status: "success", accountLast4: "6789" });
    expect(String(paid.paidBy)).toBe(admin.id);
    expect(await Notification.countDocuments({ user: live.provider.user._id, type: "settlement.paid" })).toBe(1);

    // Duplicate and replayed events change nothing.
    await webhook("transfer.success", { reference: ref, status: "success", amount: 850_000, id: 77 });
    await webhook("transfer.success", { reference: ref, status: "success", amount: 850_000, id: 78 });
    expect(await Notification.countDocuments({ user: live.provider.user._id, type: "settlement.paid" })).toBe(1);
    expect(await AuditLog.countDocuments({ entityId: st.id, action: "settlement.paid" })).toBe(1);
  });

  it("only one of two simultaneous sends goes through", async () => {
    const { admin, st } = await approvedSettlement();
    const results = await Promise.all([errCode(sendSettlementPayout(admin, st.id)), errCode(sendSettlementPayout(admin, st.id))]);
    expect(results.sort()).toEqual(["CONFLICT", "OK"]);
    expect(gw.calls.filter((c) => c.path === "/transfer")).toHaveLength(1);
  });

  it("completes with the OTP Paystack sends, and keeps waiting after a wrong one", async () => {
    gw.next = "otp";
    const { admin, st } = await approvedSettlement();
    expect(await sendSettlementPayout(admin, st.id)).toMatchObject({ status: "sending", transferStatus: "otp" });
    await resendPayoutOtp(admin, st.id);
    expect(gw.calls.find((c) => c.path === "/transfer/resend_otp")!.body).toMatchObject({ reason: "resend_otp" });

    expect(await errCode(finalizePayoutOtp(admin, st.id, "000000"))).toBe("BAD_REQUEST");
    expect((await doc(st.id))!.transfers[0]!.status).toBe("otp");
    expect(await finalizePayoutOtp(admin, st.id, "123456")).toMatchObject({ status: "paid", transferStatus: "success" });
    expect(await errCode(finalizePayoutOtp(admin, st.id, "123456"))).toBe("CONFLICT");
  });

  it("puts a refused transfer back to approved, tells admins, and a new attempt gets a new reference", async () => {
    gw.next = "balance";
    const { admin, st } = await approvedSettlement();
    await expect(sendSettlementPayout(admin, st.id)).rejects.toThrow(/balance is not enough/);
    const after = (await doc(st.id))!;
    expect(after.status).toBe("approved");
    expect(after.transfers[0]).toMatchObject({ status: "failed", message: expect.stringMatching(/balance/) });
    expect(await Notification.countDocuments({ user: admin.id, type: "settlement.payout_failed" })).toBe(1);

    gw.next = "success";
    expect(await sendSettlementPayout(admin, st.id)).toMatchObject({ status: "paid" });
    const done = (await doc(st.id))!;
    expect(done.transfers.map((t: { reference: string }) => t.reference)).toEqual([transferReference(st.reference, 1), transferReference(st.reference, 2)]);
    expect(done.payoutReference).toBe(transferReference(st.reference, 2));
  });

  it("after a timeout, waits for Paystack rather than sending twice", async () => {
    gw.next = "timeout";
    const { admin, st } = await approvedSettlement();
    expect(await sendSettlementPayout(admin, st.id)).toMatchObject({ status: "sending", transferStatus: "initiating" });
    expect(await errCode(sendSettlementPayout(admin, st.id))).toBe("CONFLICT");
    // The transfer did reach Paystack; the daily job finds it and records it.
    const ref = transferReference(st.reference, 1);
    gw.transfers.get(ref)!.status = "success";
    expect(await syncOpenPayouts()).toEqual({ checked: 1, failed: 0 });
    expect((await doc(st.id))!.status).toBe("paid");
  });

  it("treats a transfer Paystack never created as failed, but only after a grace period", async () => {
    const { admin, st } = await approvedSettlement();
    gw.next = "timeout";
    await sendSettlementPayout(admin, st.id);
    gw.transfers.clear(); // it never arrived
    expect(await syncSettlementPayout(st.id)).toMatchObject({ status: "sending" });
    await Settlement.updateOne({ _id: st.id }, { $set: { "transfers.0.initiatedAt": new Date(Date.now() - 11 * 60_000) } });
    expect(await syncSettlementPayout(st.id)).toMatchObject({ status: "approved", transferStatus: "not_found" });
  });

  it("reopens a payout the bank reversed, and tells the provider", async () => {
    gw.next = "success";
    const { admin, st, live } = await approvedSettlement();
    await sendSettlementPayout(admin, st.id);
    const ref = transferReference(st.reference, 1);
    gw.transfers.get(ref)!.status = "reversed";
    gw.transfers.get(ref)!.gateway_response = "Account closed";
    await webhook("transfer.reversed", { reference: ref, status: "reversed", amount: 850_000 });
    const after = (await doc(st.id))!;
    expect(after).toMatchObject({ status: "approved" });
    expect(after.paidAt).toBeUndefined();
    expect(after.payoutReference).toBeUndefined();
    expect(after.transfers[0]).toMatchObject({ status: "reversed", message: "Account closed" });
    expect(await Notification.countDocuments({ user: live.provider.user._id, type: "settlement.reversed" })).toBe(1);
  });

  it("never marks paid when Paystack reports a different amount", async () => {
    const { admin, st } = await approvedSettlement();
    await sendSettlementPayout(admin, st.id);
    const ref = transferReference(st.reference, 1);
    Object.assign(gw.transfers.get(ref)!, { status: "success", amount: 85_000 });
    await syncSettlementPayout(st.id);
    expect((await doc(st.id))!.status).toBe("sending");
    expect(await AuditLog.countDocuments({ entityId: st.id, action: "settlement.payout_mismatch" })).toBe(1);
  });
});

describe("payout safeguards", () => {
  it("is off unless enabled, and needs a bank account confirmed with Paystack", async () => {
    const { admin, st } = await approvedSettlement({ verified: false });
    expect((await payoutReadiness(admin, st.id)).reasons.join(" ")).toMatch(/hasn't been confirmed/);
    expect(await errCode(sendSettlementPayout(admin, st.id))).toBe("CONFLICT");
    delete process.env.PAYSTACK_TRANSFERS_ENABLED;
    expect(await payoutReadiness(admin, st.id)).toMatchObject({ enabled: false, canSend: false });
    expect(await errCode(sendSettlementPayout(admin, st.id))).toBe("CONFLICT");
    expect(gw.calls.filter((c) => c.path === "/transfer" || c.path === "/transferrecipient")).toHaveLength(0);
  });

  it("won't send after the provider changes bank details, or after a refund on one of its payments", async () => {
    const a = await approvedSettlement();
    await setBankDetails(a.live.provider.session, bankDetailsSchema.parse({ bankCode: "044", accountNumber: "0987654321" }));
    expect((await payoutReadiness(a.admin, a.st.id)).reasons.join(" ")).toMatch(/changed their bank details after this settlement was approved/);
    expect(await errCode(sendSettlementPayout(a.admin, a.st.id))).toBe("CONFLICT");

    const b = await approvedSettlement();
    await Payment.updateOne({ _id: b.pay._id }, { $push: { refunds: { amountKobo: 100_000, status: "processed", portion: "storage", reason: "late", createdBy: b.admin.id, createdAt: new Date(Date.now() + 1000) } } });
    expect((await payoutReadiness(b.admin, b.st.id)).reasons.join(" ")).toMatch(/refund was made/);
    expect(gw.calls.filter((c) => c.path === "/transfer")).toHaveLength(0);
  });

  it("applies the two-person rule when it's switched on", async () => {
    const { admin, st } = await approvedSettlement();
    await setPayoutsRequireSecondAdmin(admin, true);
    try {
      expect(await errCode(sendSettlementPayout(admin, st.id))).toBe("FORBIDDEN");
      const { session: second } = await makeUser("admin");
      expect(await sendSettlementPayout(second as SessionUser, st.id)).toMatchObject({ status: "sending" });
      expect(await AuditLog.countDocuments({ action: "settings.payout_two_person_on" })).toBe(1);
    } finally {
      await setPayoutsRequireSecondAdmin(admin, false);
    }
  });

  it("blocks refunds on a settlement's payments while its payout is in flight", async () => {
    const { admin, st, pay } = await approvedSettlement();
    await sendSettlementPayout(admin, st.id);
    await expect(refundPayment(admin, pay._id.toString(), { reason: "Customer asked" })).rejects.toThrow(/hasn't been paid out/);
  });
});
