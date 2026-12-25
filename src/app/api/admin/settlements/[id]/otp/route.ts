import { z } from "zod";
import { idParam, json, parseJson, route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { finalizePayoutOtp, resendPayoutOtp } from "@/modules/settlement/payout";

const otpSchema = z.object({ otp: z.string().trim().regex(/^\d{4,8}$/, "Enter the code Paystack sent") });

/** Finish a payout that's waiting for Paystack's OTP. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { otp } = await parseJson(req, otpSchema);
  return json(await finalizePayoutOtp(admin, await idParam(params), otp));
});

/** Ask Paystack to send the OTP again. */
export const PUT = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const admin = await requireAdmin();
  await resendPayoutOtp(admin, await idParam(params));
  return json({ ok: true });
});
