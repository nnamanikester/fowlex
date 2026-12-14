import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { cleanRecoveryCode, decryptSecret, encryptSecret, hashRecoveryCode, newRecoveryCodes } from "./secrets";

const KEY = randomBytes(32).toString("base64");
beforeEach(() => {
  process.env.ADMIN_TOTP_KEY = KEY;
});
afterEach(() => {
  process.env.ADMIN_TOTP_KEY = KEY;
});

describe("encrypting authenticator secrets", () => {
  it("round-trips, and never stores the secret as it is", () => {
    const stored = encryptSecret("JBSWY3DPEHPK3PXP");
    expect(stored).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(stored).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptSecret(stored)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("encrypts the same secret differently each time (a fresh nonce)", () => {
    expect(encryptSecret("same")).not.toBe(encryptSecret("same"));
  });

  it("refuses a secret that was tampered with", () => {
    const [v, iv, tag, data] = encryptSecret("JBSWY3DPEHPK3PXP").split(".");
    const flipped = Buffer.from(data, "base64url");
    flipped[0] ^= 1;
    expect(() => decryptSecret([v, iv, tag, flipped.toString("base64url")].join("."))).toThrow();
    expect(() => decryptSecret("plain-text")).toThrow("That isn't an encrypted secret.");
    expect(() => decryptSecret("v2.a.b.c")).toThrow("That isn't an encrypted secret.");
  });

  it("can't be read with another key", () => {
    const stored = encryptSecret("JBSWY3DPEHPK3PXP");
    process.env.ADMIN_TOTP_KEY = randomBytes(32).toString("base64");
    expect(() => decryptSecret(stored)).toThrow();
  });

  it("needs a 32-byte key", () => {
    delete process.env.ADMIN_TOTP_KEY;
    expect(() => encryptSecret("x")).toThrow(/ADMIN_TOTP_KEY/);
    process.env.ADMIN_TOTP_KEY = randomBytes(16).toString("base64");
    expect(() => encryptSecret("x")).toThrow(/ADMIN_TOTP_KEY/);
  });
});

describe("recovery codes", () => {
  it("makes ten different codes that can't be misread", () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/);
  });

  it("hashes what was typed however it was typed", () => {
    const [code] = newRecoveryCodes(1);
    expect(hashRecoveryCode(code.toUpperCase().replace("-", " "))).toBe(hashRecoveryCode(code));
    expect(hashRecoveryCode(code)).toMatch(/^[0-9a-f]{64}$/);
    expect(cleanRecoveryCode("abcde-fghjk")).toBe("abcdefghjk");
    expect(cleanRecoveryCode("too-short")).toBeNull();
    expect(cleanRecoveryCode(42)).toBeNull();
  });
});
