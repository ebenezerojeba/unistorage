import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import { SMTPServer } from "smtp-server";
import { sendEmail } from "@/lib/email";

type Received = { from: string; to: string[]; auth?: string; raw: string };

// A real SMTP server on localhost, so Nodemailer is exercised end to end.
let server: SMTPServer;
let port = 0;
const received: Received[] = [];

beforeAll(async () => {
  server = new SMTPServer({
    authOptional: false,
    allowInsecureAuth: true,
    disabledCommands: ["STARTTLS"],
    onAuth(auth, _session, cb) {
      if (auth.username === "mailer" && auth.password === "s3cret") return cb(null, { user: auth.username });
      cb(new Error("Invalid credentials"));
    },
    onRcptTo(address, _session, cb) {
      if (address.address.endsWith("@blocked.test")) return cb(new Error("Mailbox unavailable"));
      cb();
    },
    onData(stream, session, cb) {
      const chunks: Buffer[] = [];
      stream.on("data", (c: Buffer) => chunks.push(c));
      stream.on("end", () => {
        received.push({
          from: session.envelope.mailFrom ? session.envelope.mailFrom.address : "",
          to: session.envelope.rcptTo.map((r) => r.address),
          auth: String(session.user ?? ""),
          raw: Buffer.concat(chunks).toString("utf8"),
        });
        cb();
      });
    },
    logger: false,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

afterEach(() => {
  vi.unstubAllEnvs();
  received.length = 0;
});

function useSmtp(overrides: Record<string, string> = {}) {
  vi.stubEnv("SMTP_HOST", "127.0.0.1");
  vi.stubEnv("SMTP_PORT", String(port));
  vi.stubEnv("SMTP_SECURE", "false");
  vi.stubEnv("SMTP_USER", "mailer");
  vi.stubEnv("SMTP_PASS", "s3cret");
  vi.stubEnv("EMAIL_FROM", "STORESPACE <no-reply@storespace.test>");
  for (const [k, v] of Object.entries(overrides)) vi.stubEnv(k, v);
}

describe("sendEmail over SMTP (Nodemailer)", () => {
  it("delivers a message with text and escaped HTML parts", async () => {
    useSmtp();
    const res = await sendEmail({ to: "ada@example.com", subject: "Booking confirmed", text: "Hi Ada,\n\nYour space <B12> is ready." });
    expect(res).toEqual({ sent: true });
    expect(received).toHaveLength(1);
    const [mail] = received;
    expect(mail.from).toBe("no-reply@storespace.test");
    expect(mail.to).toEqual(["ada@example.com"]);
    expect(mail.auth).toBe("mailer");
    expect(mail.raw).toMatch(/^Subject: Booking confirmed/m);
    expect(mail.raw).toContain("Your space <B12> is ready.");
    expect(mail.raw).toContain("&lt;B12&gt;");
    expect(mail.raw).toMatch(/multipart\/alternative/);
  });

  it("reports failure instead of throwing when credentials are wrong", async () => {
    useSmtp({ SMTP_PASS: "wrong" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(sendEmail({ to: "ada@example.com", subject: "x", text: "x" })).resolves.toEqual({ sent: false });
    expect(received).toHaveLength(0);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("reports failure when the recipient is refused", async () => {
    useSmtp();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(sendEmail({ to: "someone@blocked.test", subject: "x", text: "x" })).resolves.toEqual({ sent: false });
    expect(received).toHaveLength(0);
    err.mockRestore();
  });

  it("reports failure when the server is unreachable", async () => {
    useSmtp({ SMTP_PORT: "1" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(sendEmail({ to: "ada@example.com", subject: "x", text: "x" })).resolves.toEqual({ sent: false });
    err.mockRestore();
  });

  it("logs instead of sending when SMTP_HOST is not set", async () => {
    vi.stubEnv("SMTP_HOST", "");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(sendEmail({ to: "ada@example.com", subject: "Hello", text: "Body" })).resolves.toEqual({ sent: false });
    expect(info).toHaveBeenCalledWith(expect.stringContaining('subject="Hello"'));
    expect(received).toHaveLength(0);
    info.mockRestore();
  });
});
