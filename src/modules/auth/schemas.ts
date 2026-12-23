import { z } from "zod";

export const nigerianPhone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => /^(\+234|0)[789][01]\d{8}$/.test(v), "Enter a valid Nigerian phone number, e.g. 08031234567");

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(128, "Password is too long")
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), "Use upper and lower case letters and a number");

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(200),
  phone: nigerianPhone,
  password: passwordSchema,
  role: z.enum(["customer", "provider"]),
  acceptTerms: z.literal(true, { error: "You must accept the terms and privacy policy" }),
  marketingOptIn: z.boolean().optional().default(false),
});
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password").max(128),
});
export type LoginInput = z.input<typeof loginSchema>;

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: nigerianPhone,
  marketingOptIn: z.boolean(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});
