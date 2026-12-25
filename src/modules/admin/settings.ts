import "server-only";
import type { ClientSession } from "mongoose";
import { connectDB } from "@/lib/db";
import type { SessionUser } from "@/modules/auth/session";
import { audit } from "./audit";
import { PlatformSetting } from "./model";
import type { SettingsInput } from "./schemas";

/** Returns the singleton platform settings, creating defaults on first use. */
export async function getSettings(session?: ClientSession) {
  await connectDB();
  const existing = await PlatformSetting.findOne({ key: "global" }).session(session ?? null).lean();
  if (existing) return existing;
  await PlatformSetting.updateOne({ key: "global" }, { $setOnInsert: { key: "global" } }, { upsert: true, session });
  return (await PlatformSetting.findOne({ key: "global" }).session(session ?? null).lean())!;
}

/** Admin: change platform settings. Existing bookings keep the commission and fees frozen on them. */
export async function updateSettings(admin: SessionUser, input: SettingsInput) {
  const before = await getSettings();
  const next = {
    commissionBps: input.commissionPercent,
    pickupFeeKobo: input.pickupFee,
    returnDeliveryFeeKobo: input.returnDeliveryFee,
    bookingHoldMinutes: input.bookingHoldMinutes,
    collectionCodeTtlMinutes: input.collectionCodeTtlMinutes,
    settlementHoldDays: input.settlementHoldDays,
  };
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(next)) {
    const old = (before as Record<string, unknown>)[k];
    if (old !== v) changes[k] = { from: old, to: v };
  }
  if (Object.keys(changes).length === 0) return { changed: [] as string[] };
  await PlatformSetting.updateOne({ key: "global" }, { $set: { ...next, updatedBy: admin.id } });
  await audit({ id: admin.id, role: "admin" }, "settings.update", { type: "PlatformSetting", id: before._id }, Object.keys(changes).join(", "), changes);
  return { changed: Object.keys(changes) };
}

/** Admin: switch the two-person rule for Paystack payouts on or off. Audited. */
export async function setPayoutsRequireSecondAdmin(admin: SessionUser, required: boolean) {
  const before = await getSettings();
  if ((before.payoutsRequireSecondAdmin ?? false) === required) return { changed: false };
  await PlatformSetting.updateOne({ key: "global" }, { $set: { payoutsRequireSecondAdmin: required, updatedBy: admin.id } });
  await audit({ id: admin.id, role: "admin" }, required ? "settings.payout_two_person_on" : "settings.payout_two_person_off", { type: "PlatformSetting", id: before._id }, required ? "Payouts now need a second administrator" : "Payouts no longer need a second administrator", {
    payoutsRequireSecondAdmin: { from: before.payoutsRequireSecondAdmin ?? false, to: required },
  });
  return { changed: true };
}

/** Admin: the AI kill switch. Audited like every other setting. */
export async function setAiEnabled(admin: SessionUser, enabled: boolean) {
  const before = await getSettings();
  if ((before.aiEnabled ?? true) === enabled) return { changed: false };
  await PlatformSetting.updateOne({ key: "global" }, { $set: { aiEnabled: enabled, updatedBy: admin.id } });
  await audit({ id: admin.id, role: "admin" }, enabled ? "settings.ai_enabled" : "settings.ai_disabled", { type: "PlatformSetting", id: before._id }, enabled ? "AI features switched on" : "AI features switched off", {
    aiEnabled: { from: before.aiEnabled ?? true, to: enabled },
  });
  return { changed: true };
}
