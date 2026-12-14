import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Authenticator codes (RFC 6238 TOTP over RFC 4226 HOTP): HMAC-SHA1, 30-second steps, 6 digits,
 * what Google Authenticator, 1Password, Authy and every other authenticator app make by default.
 */
export const STEP_SECONDS = 30;
export const DIGITS = 6;
/** A code from the step before or after is accepted too: a phone's clock a little off, a slow typist. */
export const DRIFT_STEPS = 1;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32, without padding: how authenticator apps take a secret. */
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Reads a base32 secret, forgiving spaces, lower case and padding (as people copy them). */
export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error("That isn't a base32 secret.");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** RFC 4226: the code for one counter value. */
export function hotp(secret: Buffer, counter: number, digits = DIGITS, algorithm = "sha1"): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hash = createHmac(algorithm, secret).update(message).digest();
  const offset = hash[hash.length - 1] & 0x0f;
  const binary = (hash.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(binary).padStart(digits, "0");
}

/** The time step a moment falls in. */
export const stepAt = (now: Date | number) => Math.floor(Number(now) / 1000 / STEP_SECONDS);

/** RFC 6238: the code for a moment. */
export const totp = (secret: Buffer, now: Date | number, digits = DIGITS, algorithm = "sha1") =>
  hotp(secret, stepAt(now), digits, algorithm);

/** Six digits, with any spaces people type ("123 456") taken out; null for anything else. */
export function cleanCode(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const digits = code.replace(/\s/g, "");
  return new RegExp(`^\\d{${DIGITS}}$`).test(digits) ? digits : null;
}

/**
 * The step a code is right for, within the allowed drift, and only if it is later than `afterStep`
 * (the last step used): a code already used, or one older than it, is refused, so a code seen over
 * someone's shoulder can't be used again. Null when the code doesn't match.
 */
export function matchStep(secret: Buffer, code: unknown, now: Date | number, afterStep = -1): number | null {
  const clean = cleanCode(code);
  if (!clean) return null;
  const current = stepAt(now);
  let found: number | null = null;
  // Checks every candidate (no early exit), comparing in constant time.
  for (let step = current - DRIFT_STEPS; step <= current + DRIFT_STEPS; step++) {
    const expected = Buffer.from(hotp(secret, step));
    if (timingSafeEqual(expected, Buffer.from(clean)) && step > afterStep && found === null) found = step;
  }
  return found;
}

/** A new secret: 160 random bits, as RFC 4226 recommends, in base32. */
export const newTotpSecret = () => base32Encode(randomBytes(20));

/** The link an authenticator app reads from the QR code: issuer, account and secret. */
export function otpauthUri({ secret, account, issuer }: { secret: string; account: string; issuer: string }) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params}`;
}
