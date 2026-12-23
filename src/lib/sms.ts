import "server-only";

/**
 * SMS is prepared for future implementation (e.g. Termii, Africa's Talking).
 * Add a provider by implementing SmsProvider and selecting it via SMS_PROVIDER.
 */
export interface SmsProvider {
  send(to: string, message: string): Promise<{ sent: boolean }>;
}

class DisabledSms implements SmsProvider {
  async send() {
    return { sent: false };
  }
}

export function smsProvider(): SmsProvider {
  switch (process.env.SMS_PROVIDER) {
    // case "termii": return new TermiiSms(process.env.SMS_API_KEY!);
    default:
      return new DisabledSms();
  }
}
