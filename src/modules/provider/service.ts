import "server-only";
import type { Types } from "mongoose";
import { connectDB, withTransaction } from "@/lib/db";
import { encrypt } from "@/lib/crypto";
import { AppError, badRequest, conflict, notFound } from "@/lib/errors";
import { resolveAccount } from "@/lib/paystack";
import { bankByCode } from "./banks";
import { privateDownloadUrl, uploadBuffer } from "@/lib/cloudinary";
import { audit } from "@/modules/admin/audit";
import { notify, notifyAdmins } from "@/modules/notification/service";
import { StorageListing } from "@/modules/storage/model";
import { User } from "@/modules/user/model";
import type { SessionUser } from "@/modules/auth/session";
import { ProviderProfile } from "./model";
import { requiredDocuments, type DocumentKind } from "./constants";
import type { z } from "zod";
import type { bankDetailsSchema, providerProfileSchema } from "./schemas";

const EDITABLE_STATUSES = ["draft", "rejected", "approved", "pending"];

type DocLike = { _id: Types.ObjectId; kind: string; originalName?: string | null; format: string; uploadedAt: Date };
type RawProfile = Awaited<ReturnType<typeof loadRaw>>;
function loadRaw(filter: Record<string, unknown>) {
  return ProviderProfile.findOne(filter).select("+documents +bank").lean();
}

/**
 * Strip secrets before a profile leaves the service layer: no encrypted
 * account number, and documents exposed only by id/kind/name (never the
 * private Cloudinary public id).
 */
export function toSafeProfile(p: NonNullable<RawProfile>) {
  const { bank, documents, ...rest } = p;
  return {
    ...rest,
    bank: bank ? { bankName: bank.bankName, bankCode: bank.bankCode, accountName: bank.accountName, accountNumberLast4: bank.accountNumberLast4, verified: !!bank.verified } : undefined,
    documents: ((documents ?? []) as DocLike[]).map((d) => ({ _id: d._id, kind: d.kind, originalName: d.originalName, format: d.format, uploadedAt: d.uploadedAt })),
  };
}
export type SafeProviderProfile = ReturnType<typeof toSafeProfile>;

export async function getProviderProfileForUser(userId: string) {
  await connectDB();
  const p = await loadRaw({ user: userId });
  return p ? toSafeProfile(p) : null;
}

export async function upsertProviderProfile(user: SessionUser, input: z.output<typeof providerProfileSchema>) {
  await connectDB();
  const existing = await ProviderProfile.findOne({ user: user.id });
  if (existing && !EDITABLE_STATUSES.includes(existing.status)) throw conflict("Your profile can't be edited while suspended");
  const data = {
    providerType: input.providerType,
    displayName: input.displayName,
    businessName: input.businessName || undefined,
    cacNumber: input.cacNumber?.toUpperCase().replace(/\s/g, "") || undefined,
    bio: input.bio || undefined,
    phone: input.phone,
    address: input.address,
    city: input.city,
    state: input.state,
  };
  if (existing) {
    // Changing legal identity after approval sends the provider back for review.
    const identityChanged =
      existing.status === "approved" &&
      (existing.providerType !== data.providerType || existing.businessName !== data.businessName || existing.cacNumber !== data.cacNumber);
    existing.set(data);
    if (identityChanged) {
      existing.status = "pending";
      existing.submittedAt = new Date();
    }
    await existing.save();
    if (identityChanged) await StorageListing.updateMany({ provider: existing._id }, { providerType: data.providerType });
    await audit({ id: user.id, role: "provider" }, "provider.profile_update", { type: "ProviderProfile", id: existing.id }, identityChanged ? "Identity changed: re-verification required" : undefined);
    return existing;
  }
  const created = await ProviderProfile.create({ user: user.id, ...data, status: "draft" });
  await audit({ id: user.id, role: "provider" }, "provider.profile_create", { type: "ProviderProfile", id: created.id });
  return created;
}

export async function addVerificationDocument(user: SessionUser, kind: DocumentKind, file: { buffer: Buffer; ext: string; resourceType: "image" | "raw"; originalName: string }) {
  await connectDB();
  const profile = await ProviderProfile.findOne({ user: user.id }).select("+documents");
  if (!profile) throw badRequest("Create your provider profile first");
  if (profile.status === "suspended") throw conflict("Your account is suspended");
  if (profile.documents.length >= 10) throw badRequest("You can upload at most 10 documents");
  const result = await uploadBuffer(file.buffer, { folder: `verification/${profile.id}`, visibility: "private", resourceType: file.resourceType });
  profile.documents.push({ kind, publicId: result.public_id, format: file.ext, resourceType: file.resourceType, originalName: file.originalName, uploadedAt: new Date() });
  await profile.save();
  await audit({ id: user.id, role: "provider" }, "provider.document_upload", { type: "ProviderProfile", id: profile.id }, kind);
  const doc = profile.documents[profile.documents.length - 1]!;
  return { id: doc._id.toString(), kind: doc.kind, originalName: doc.originalName, uploadedAt: doc.uploadedAt };
}

export async function removeVerificationDocument(user: SessionUser, docId: string) {
  await connectDB();
  const profile = await ProviderProfile.findOne({ user: user.id }).select("+documents");
  if (!profile) throw notFound();
  if (profile.status === "pending" || profile.status === "approved") throw conflict("Documents can't be removed while under review or after approval");
  const doc = profile.documents.id(docId);
  if (!doc) throw notFound("Document not found");
  doc.deleteOne();
  await profile.save();
  // The private asset is kept for the audit trail; it is no longer referenced.
}

export async function setBankDetails(user: SessionUser, input: z.output<typeof bankDetailsSchema>) {
  await connectDB();
  const profile = await ProviderProfile.findOne({ user: user.id }).select("+bank");
  if (!profile) throw badRequest("Create your provider profile first");
  let bankName = input.bankName ?? "";
  let accountName = input.accountName ?? "";
  let verified = false;
  if (input.bankCode) {
    // Name and bank come from Paystack, never from the form.
    const bank = await bankByCode(input.bankCode);
    if (!bank) throw new AppError("VALIDATION_ERROR", "Choose your bank from the list", [{ path: "bankCode", message: "Choose your bank from the list" }]);
    const found = await resolveAccount(input.accountNumber, bank.code);
    if (!found) throw new AppError("VALIDATION_ERROR", `We couldn't find that account at ${bank.name}. Check the number and bank.`, [{ path: "accountNumber", message: `No account with this number at ${bank.name}` }]);
    bankName = bank.name;
    accountName = found.accountName;
    verified = true;
  }
  const hadBank = !!profile.bank;
  profile.bank = {
    bankName,
    bankCode: input.bankCode || undefined,
    accountName,
    accountNumberEncrypted: encrypt(input.accountNumber),
    accountNumberLast4: input.accountNumber.slice(-4),
    verified,
    recipientCode: undefined,
    updatedAt: new Date(),
  };
  await profile.save();
  await audit({ id: user.id, role: "provider" }, "provider.bank_update", { type: "ProviderProfile", id: profile.id }, `${bankName}, account ending ${input.accountNumber.slice(-4)}${verified ? " (confirmed with the bank)" : ""}`);
  if (hadBank) {
    // Changing where money goes is a classic account-takeover move, so always tell the owner.
    await notify({
      userId: user.id,
      type: "provider.bank_changed",
      title: "Your payout bank account was changed",
      body: `Payouts will now go to ${bankName}, account ending ${input.accountNumber.slice(-4)}. If you didn't make this change, contact us straight away.`,
      link: "/provider/onboarding",
    });
  }
  return { bankName, accountName, accountNumberLast4: input.accountNumber.slice(-4), verified };
}

/** What's still missing before the provider can submit for verification. */
export function verificationChecklist(profile: { providerType: "individual" | "business"; documents?: { kind: string }[]; bank?: unknown }) {
  const have = new Set((profile.documents ?? []).map((d) => d.kind));
  const missingDocuments = requiredDocuments(profile.providerType).filter((k) => !have.has(k));
  return { missingDocuments, hasBank: !!profile.bank, ready: missingDocuments.length === 0 && !!profile.bank };
}

export async function submitForVerification(user: SessionUser) {
  await connectDB();
  const profile = await ProviderProfile.findOne({ user: user.id }).select("+documents +bank");
  if (!profile) throw badRequest("Create your provider profile first");
  if (!["draft", "rejected"].includes(profile.status)) throw conflict(`Your profile is already ${profile.status}`);
  const check = verificationChecklist(profile);
  if (!check.ready) {
    throw badRequest(
      check.missingDocuments.length ? `Upload the required documents first: ${check.missingDocuments.join(", ").replace(/_/g, " ")}` : "Add your bank details for payouts first",
    );
  }
  profile.status = "pending";
  profile.submittedAt = new Date();
  profile.reviewNote = undefined;
  await profile.save();
  await audit({ id: user.id, role: "provider" }, "provider.submit_verification", { type: "ProviderProfile", id: profile.id });
  await notifyAdmins({ type: "provider.pending", title: "New provider application", body: `${profile.displayName} has submitted their verification documents.`, link: `/admin/providers/${profile.id}` });
  return profile;
}

// ---------------------------------------------------------------- Administration

type AdminDecision = "approve" | "reject" | "suspend" | "reinstate";
const DECISIONS: Record<AdminDecision, { from: string[]; to: "approved" | "rejected" | "suspended"; needsReason: boolean }> = {
  approve: { from: ["pending"], to: "approved", needsReason: false },
  reject: { from: ["pending"], to: "rejected", needsReason: true },
  suspend: { from: ["approved", "pending"], to: "suspended", needsReason: true },
  reinstate: { from: ["suspended"], to: "approved", needsReason: false },
};

export async function reviewProvider(admin: SessionUser, providerId: string, decision: AdminDecision, reason: string) {
  const rule = DECISIONS[decision];
  if (rule.needsReason && reason.trim().length < 3) throw badRequest("Please give a reason; it will be shared with the provider");
  const profile = await withTransaction(async (session) => {
    const p = await ProviderProfile.findById(providerId).session(session);
    if (!p) throw notFound("Provider not found");
    if (!rule.from.includes(p.status)) throw conflict(`Cannot ${decision} a provider that is ${p.status}`);
    if (decision === "approve" || decision === "reinstate") {
      const owner = await User.findById(p.user).select("status").session(session).lean();
      if (owner?.status !== "active") throw conflict(`The provider's account is ${owner?.status ?? "missing"}; reactivate it first`);
    }
    p.status = rule.to;
    p.reviewedBy = admin.id as never;
    p.reviewedAt = new Date();
    p.reviewNote = reason || undefined;
    await p.save({ session });
    // Suspension hides every listing immediately; reinstatement does not auto-republish (listings go back to review).
    if (decision === "suspend") {
      await StorageListing.updateMany({ provider: p._id, status: { $in: ["approved", "pending_review"] } }, { status: "suspended", reviewNote: "Provider suspended" }, { session });
    }
    await audit({ id: admin.id, role: "admin" }, `provider.${decision}`, { type: "ProviderProfile", id: p.id }, reason || undefined, undefined, session);
    return p;
  });
  const messages: Record<AdminDecision, [string, string]> = {
    approve: ["You're verified on STORESPACE", "Your provider account has been approved. You can now submit storage listings for review."],
    reject: ["Your verification needs attention", `We couldn't verify your account yet. Reason: ${reason}. Update your details and resubmit.`],
    suspend: ["Your provider account has been suspended", `Your listings are hidden. Reason: ${reason}. Contact support if you believe this is a mistake.`],
    reinstate: ["Your provider account is active again", "Your account has been reinstated. Resubmit your listings for review to publish them."],
  };
  const [title, body] = messages[decision];
  await notify({ userId: profile.user.toString(), type: `provider.${decision}`, title, body, link: "/provider/onboarding" });
  return profile;
}

export async function listProvidersForAdmin(filter: { status?: string; q?: string }, page = 1, pageSize = 25) {
  await connectDB();
  const query: Record<string, unknown> = {};
  if (filter.status) query.status = filter.status;
  if (filter.q) query.displayName = { $regex: filter.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
  const [items, total] = await Promise.all([
    ProviderProfile.find(query)
      .sort({ status: 1, submittedAt: 1, createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .populate("user", "name email phone status")
      .lean(),
    ProviderProfile.countDocuments(query),
  ]);
  return { items, total, page, pageSize };
}

export async function getProviderForAdmin(providerId: string) {
  await connectDB();
  const p = await loadRaw({ _id: providerId });
  if (!p) throw notFound("Provider not found");
  const user = await User.findById(p.user).select("name email phone status createdAt").lean();
  return { ...toSafeProfile(p), userInfo: user };
}

/** Signed 5-minute URL to view a private verification document (admin only). */
export async function verificationDocumentUrl(admin: SessionUser, providerId: string, docId: string) {
  await connectDB();
  const p = await ProviderProfile.findById(providerId).select("+documents").lean();
  const doc = (p?.documents ?? []).find((d: { _id: { toString(): string } }) => d._id.toString() === docId);
  if (!p || !doc) throw notFound("Document not found");
  await audit({ id: admin.id, role: "admin" }, "provider.document_view", { type: "ProviderProfile", id: providerId }, doc.kind);
  return privateDownloadUrl(doc.publicId, doc.format, doc.resourceType as "image" | "raw");
}

export async function providerUserId(providerId: string) {
  const p = await ProviderProfile.findById(providerId).select("user").lean();
  return p?.user.toString();
}

