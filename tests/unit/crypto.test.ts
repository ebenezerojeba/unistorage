import { describe, expect, it } from "vitest";
import { decrypt, encrypt, hmacSha256, numericCode, reference, safeEqualHex } from "@/lib/crypto";
import { signSession, verifySession } from "@/modules/auth/token";

describe("crypto", () => {
  it("round-trips AES-GCM and detects tampering", () => {
    const ct = encrypt("0123456789");
    expect(ct).not.toContain("0123456789");
    expect(decrypt(ct)).toBe("0123456789");
    const parts = ct.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."))).toThrow();
  });

  it("generates codes and references", () => {
    expect(numericCode(6)).toMatch(/^\d{6}$/);
    expect(reference("BK")).toMatch(/^BK-[A-Z2-9]{8}$/);
  });

  it("compares HMACs safely", () => {
    const a = hmacSha256("k", "x");
    expect(safeEqualHex(a, hmacSha256("k", "x"))).toBe(true);
    expect(safeEqualHex(a, hmacSha256("k", "y"))).toBe(false);
    expect(safeEqualHex(a, "zz")).toBe(false);
  });
});

describe("session tokens", () => {
  const secret = "s".repeat(40);
  it("verifies its own tokens and rejects forged or altered ones", async () => {
    const t = await signSession({ sub: "abc", sv: 2 }, secret);
    expect(await verifySession(t, secret)).toEqual({ sub: "abc", sv: 2 });
    expect(await verifySession(t, "x".repeat(40))).toBeNull();
    expect(await verifySession(t + "x", secret)).toBeNull();
  });
});
