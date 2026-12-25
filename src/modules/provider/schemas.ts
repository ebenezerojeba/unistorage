import { z } from "zod";
import { nigerianPhone } from "@/modules/auth/schemas";
import { DOCUMENT_KINDS, PROVIDER_TYPES } from "./constants";

export const providerProfileSchema = z
  .object({
    providerType: z.enum(PROVIDER_TYPES),
    displayName: z.string().trim().min(2, "Enter the name customers will see").max(120),
    businessName: z.string().trim().max(160).optional().or(z.literal("")),
    cacNumber: z
      .string()
      .trim()
      .max(30)
      .regex(/^(RC|BN|IT)?\s?\d{4,9}$/i, "Enter a valid CAC number, e.g. RC1234567")
      .optional()
      .or(z.literal("")),
    bio: z.string().trim().max(2000).optional().or(z.literal("")),
    phone: nigerianPhone,
    address: z.string().trim().min(5, "Enter your address").max(300),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
  })
  .superRefine((v, ctx) => {
    if (v.providerType === "business") {
      if (!v.businessName) ctx.addIssue({ code: "custom", path: ["businessName"], message: "Registered business name is required" });
      if (!v.cacNumber) ctx.addIssue({ code: "custom", path: ["cacNumber"], message: "CAC registration number is required for businesses" });
    }
  });
export type ProviderProfileInput = z.input<typeof providerProfileSchema>;

/**
 * With a bankCode (picked from Paystack's bank list) the account is looked up
 * at Paystack and the holder's name comes from the bank, not from the form.
 * Without one (Paystack not configured), the provider types the bank and
 * name, and payouts to that account are made by hand.
 */
export const bankDetailsSchema = z
  .object({
    bankName: z.string().trim().max(100).optional().or(z.literal("")),
    bankCode: z.string().trim().regex(/^[0-9A-Za-z]{1,10}$/, "Choose your bank").optional().or(z.literal("")),
    accountName: z.string().trim().max(160).optional().or(z.literal("")),
    accountNumber: z.string().trim().regex(/^\d{10}$/, "NUBAN account numbers are 10 digits"),
  })
  .superRefine((v, ctx) => {
    if (v.bankCode) return;
    if (!v.bankName || v.bankName.length < 2) ctx.addIssue({ code: "custom", path: ["bankName"], message: "Enter your bank" });
    if (!v.accountName || v.accountName.length < 2) ctx.addIssue({ code: "custom", path: ["accountName"], message: "Enter the account name" });
  });
export type BankDetailsInput = z.input<typeof bankDetailsSchema>;

export const documentKindSchema = z.enum(DOCUMENT_KINDS);

export const reviewDecisionSchema = z.object({
  reason: z.string().trim().max(1000).optional().default(""),
});
