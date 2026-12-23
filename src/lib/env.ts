import "server-only";

/**
 * Environment access. Values are read lazily so that the app can build and
 * run the parts that don't need a given integration. Calling `requireEnv`
 * for a missing variable throws a ConfigError with a clear message.
 */
export class ConfigError extends Error {
  constructor(name: string) {
    super(`Missing required environment variable: ${name}`);
    this.name = "ConfigError";
  }
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") throw new ConfigError(name);
  return value;
}

export function optionalEnv(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() !== "" ? value : undefined;
}

export const env = {
  get mongoUri() {
    return requireEnv("MONGODB_URI");
  },
  get appUrl() {
    return (optionalEnv("NEXT_PUBLIC_APP_URL") ?? "http://localhost:3000").replace(/\/$/, "");
  },
  get authSecret() {
    const s = requireEnv("AUTH_SECRET");
    if (s.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
    return s;
  },
  get encryptionKey() {
    return requireEnv("ENCRYPTION_KEY");
  },
  get paystackSecretKey() {
    return requireEnv("PAYSTACK_SECRET_KEY");
  },
  get paystackWebhookSecret() {
    return optionalEnv("PAYSTACK_WEBHOOK_SECRET") ?? requireEnv("PAYSTACK_SECRET_KEY");
  },
  get cloudinary() {
    return {
      cloudName: requireEnv("CLOUDINARY_CLOUD_NAME"),
      apiKey: requireEnv("CLOUDINARY_API_KEY"),
      apiSecret: requireEnv("CLOUDINARY_API_SECRET"),
    };
  },
  get emailApiKey() {
    return optionalEnv("EMAIL_API_KEY");
  },
  get emailFrom() {
    return optionalEnv("EMAIL_FROM") ?? "STORESPACE <no-reply@storespace.local>";
  },
  /** Public contact address for support and privacy requests (optional). */
  get supportEmail() {
    return optionalEnv("NEXT_PUBLIC_SUPPORT_EMAIL");
  },
  get cronSecret() {
    return requireEnv("CRON_SECRET");
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
};
