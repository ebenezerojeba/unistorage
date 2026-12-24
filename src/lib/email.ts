import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { env, type SmtpConfig } from "./env";

export type EmailMessage = { to: string; subject: string; text: string; html?: string };

/**
 * Email delivery over SMTP with Nodemailer. When SMTP_HOST is not set
 * (local development), messages are logged instead of sent. Failures are
 * logged and reported, never thrown into business transactions.
 */
export async function sendEmail(msg: EmailMessage): Promise<{ sent: boolean }> {
  const smtp = env.smtp;
  if (!smtp) {
    if (!env.isProduction) console.info(`[email:dev] to=${msg.to} subject="${msg.subject}"\n${msg.text}`);
    return { sent: false };
  }
  try {
    const info = await transporterFor(smtp).sendMail({
      from: env.emailFrom,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html ?? textToHtml(msg.text),
    });
    if (info.rejected?.length) {
      console.error("[email] recipient rejected", info.response);
      return { sent: false };
    }
    return { sent: true };
  } catch (err) {
    console.error("[email] send error", err instanceof Error ? err.message : err);
    return { sent: false };
  }
}

// One pooled transporter per SMTP configuration, reused across requests.
let cached: { key: string; transporter: Transporter } | null = null;

function transporterFor(smtp: SmtpConfig): Transporter {
  const key = JSON.stringify(smtp);
  if (cached?.key === key) return cached.transporter;
  cached?.transporter.close();
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass ?? "" } : undefined,
    // Refuse to send credentials or mail over an unencrypted connection in production.
    requireTLS: env.isProduction && !smtp.secure,
    pool: true,
    maxConnections: 3,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  cached = { key, transporter };
  return transporter;
}

function textToHtml(text: string) {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#16201b">${esc.replace(/\n/g, "<br>")}</div>`;
}
