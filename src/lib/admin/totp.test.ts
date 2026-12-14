import { describe, expect, it } from "vitest";

import {
  base32Decode,
  base32Encode,
  cleanCode,
  hotp,
  matchStep,
  newTotpSecret,
  otpauthUri,
  stepAt,
  totp,
} from "./totp";

// The RFC test secrets: "12345678901234567890" (and its longer cousins for SHA-256 and SHA-512).
const SHA1 = Buffer.from("12345678901234567890");
const SHA256 = Buffer.from("12345678901234567890123456789012");
const SHA512 = Buffer.from("1234567890123456789012345678901234567890123456789012345678901234");

describe("HOTP (RFC 4226, appendix D)", () => {
  it("makes the RFC's codes for counters 0 to 9", () => {
    const expected = [
      "755224",
      "287082",
      "359152",
      "969429",
      "338314",
      "254676",
      "287922",
      "162583",
      "399871",
      "520489",
    ];
    expect(expected.map((_, counter) => hotp(SHA1, counter))).toEqual(expected);
  });
});

describe("TOTP (RFC 6238, appendix B)", () => {
  const VECTORS: [number, string, string, string][] = [
    [59, "94287082", "46119246", "90693936"],
    [1111111109, "07081804", "68084774", "25091201"],
    [1111111111, "14050471", "67062674", "99943326"],
    [1234567890, "89005924", "91819424", "93441116"],
    [2000000000, "69279037", "90698825", "38618901"],
    [20000000000, "65353130", "77737706", "47863826"],
  ];
  it.each(VECTORS)("at %i s makes the RFC's eight-digit codes", (seconds, sha1, sha256, sha512) => {
    expect(totp(SHA1, seconds * 1000, 8)).toBe(sha1);
    expect(totp(SHA256, seconds * 1000, 8, "sha256")).toBe(sha256);
    expect(totp(SHA512, seconds * 1000, 8, "sha512")).toBe(sha512);
  });

  it("makes six-digit codes by default, the last six of the RFC's", () => {
    expect(totp(SHA1, 59_000)).toBe("287082");
    expect(stepAt(59_000)).toBe(1);
  });
});

describe("base32", () => {
  it("round-trips, forgiving spaces, case and padding", () => {
    const secret = newTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
    expect(base32Encode(Buffer.from("12345678901234567890"))).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq").toString()).toBe("12345678901234567890");
    expect(base32Encode(Buffer.from("f"))).toBe("MY");
    expect(base32Decode("MY======").toString()).toBe("f");
    expect(() => base32Decode("not base32!")).toThrow();
  });
});

describe("checking a code", () => {
  const secret = SHA1;
  const now = 1_700_000_000_000;
  const at = (offsetSteps: number) => hotp(secret, stepAt(now) + offsetSteps);

  it("takes the current code, and one step either side", () => {
    expect(matchStep(secret, at(0), now)).toBe(stepAt(now));
    expect(matchStep(secret, at(-1), now)).toBe(stepAt(now) - 1);
    expect(matchStep(secret, at(1), now)).toBe(stepAt(now) + 1);
  });

  it("refuses codes two steps away, wrong codes and anything that isn't six digits", () => {
    expect(matchStep(secret, at(-2), now)).toBeNull();
    expect(matchStep(secret, at(2), now)).toBeNull();
    const wrong = String((Number(at(0)) + 1) % 1_000_000).padStart(6, "0");
    expect([at(-1), at(1)]).not.toContain(wrong);
    expect(matchStep(secret, wrong, now)).toBeNull();
    for (const bad of ["", "12345", "1234567", "abcdef", 123456, null, undefined])
      expect(matchStep(secret, bad, now)).toBeNull();
  });

  it("refuses a code already used, or older than the last one used", () => {
    const step = matchStep(secret, at(0), now)!;
    expect(matchStep(secret, at(0), now, step)).toBeNull();
    expect(matchStep(secret, at(-1), now, step)).toBeNull();
    expect(matchStep(secret, at(1), now, step)).toBe(step + 1);
  });

  it("takes codes typed with a space", () => {
    expect(cleanCode(" 123 456 ")).toBe("123456");
    expect(matchStep(secret, `${at(0).slice(0, 3)} ${at(0).slice(3)}`, now)).toBe(stepAt(now));
  });
});

describe("otpauthUri", () => {
  it("names the issuer and account for the authenticator app", () => {
    const uri = otpauthUri({ secret: "JBSWY3DPEHPK3PXP", account: "ada@fowlex.com", issuer: "Fowlex Admin" });
    expect(uri).toBe(
      "otpauth://totp/Fowlex%20Admin%3Aada%40fowlex.com?secret=JBSWY3DPEHPK3PXP&issuer=Fowlex+Admin&algorithm=SHA1&digits=6&period=30",
    );
  });
});
