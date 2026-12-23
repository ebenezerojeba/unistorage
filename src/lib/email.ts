import "server-only";
import { env } from "./env";

export type EmailMessage = { to: string; subject: string; text: string; html?: string };

/**
 * Email delivery through Resend's HTTP API. When EMAIL_API_KEY is not set
 * (local development), messages are logged instead of sent. Failures are
 * logged and reported, never thrown into business transactions.
 */
export async function sendEmail(msg: EmailMessage): Promise<{ sent: boolean }> {
  const key = env.emailApiKey;
  if (!key) {
    if (!env.isProduction) console.info(`[email:dev] to=${msg.to} subject="${msg.subject}"\n${msg.text}`);
    return { sent: false };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.emailFrom, to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html ?? textToHtml(msg.text) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error("[email] send failed", res.status, await res.text().catch(() => ""));
      return { sent: false };
    }
    return { sent: true };
  } catch (err) {
    console.error("[email] send error", err);
    return { sent: false };
  }
}

function textToHtml(text: string) {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#16201b">${esc.replace(/\n/g, "<br>")}</div>`;
}
